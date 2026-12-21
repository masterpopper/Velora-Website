import {registerDevice,recoveryContext,approveRecovery} from './registration.mjs';
import {adminLogin,adminLogout,requireAdmin,loginPage} from './admin-auth.mjs';
import {legacyReceipt} from './legacy-support.mjs';
import {ensureSchema} from './schema.mjs';
import {signingMaterial} from './signing.mjs';
import {phoneSession,authorizePhone} from './phone.mjs';
import {requestRelink,approveRelink} from './relink.mjs';
import {startAuth,finishAuth,logout} from './auth.mjs';
import {stripeClient} from './monthly-checkout.mjs';
import {monthlyCheckout} from './monthly-checkout.mjs';
import {monthlyWebhook} from './monthly-webhook.mjs';
import {json,HttpError,assert,body,rate,sameOrigin,account,hash,now,token,cookie,sessionCookie} from './security.mjs';
import {pairDevice,deviceStatus,claimPair} from './pairing.mjs';
import {authenticatedDevice,signedEntitlements,publicKeys,deviceGrants} from './entitlements.mjs';
import {complimentary} from './admin.mjs';
export default {async fetch(request,bindings){
 const env={...bindings,DB:bindings.DB?.withSession?bindings.DB.withSession('first-primary'):bindings.DB};
 try{
  const url=new URL(request.url);let decoded;try{decoded=decodeURIComponent(url.pathname);}catch{throw new HttpError(400,'invalid_path');}const path=decoded.replace(/\/+/g,'/').replace(/\/$/,'');
  assert(env.DB,503,'database_not_configured');assert(url.origin===env.SITE_ORIGIN,403,'host_rejected');await ensureSchema(env.DB);
  const bearer=request.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
  const ip=request.headers.get('CF-Connecting-IP')||'local';
  if(path==='/api/config'&&request.method==='GET')return json({enabled:env.PURCHASES_ENABLED==='true'&&(env.PAYMENTS_MODE==='test'||env.LIVE_PAYMENTS_APPROVED==='true')&&!!(env.STRIPE_SECRET_KEY&&env.STRIPE_WEBHOOK_SECRET),monthly_amount:500,currency:'usd'});
  if(path==='/api/admin/login'&&request.method==='POST')return await adminLogin(request,env,ip);
  if(path==='/api/admin/logout'&&request.method==='POST')return await adminLogout(request,env);
  if(path==='/admin'||path==='/admin/index.html'){
   try{await requireAdmin(request,env);}catch(error){if(error instanceof HttpError&&(error.status===401||error.status===503))return new Response(loginPage,{status:200,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});throw error;}
  }
  if(path==='/api/auth/start'&&request.method==='GET'){await rate(env,'v5-auth:'+ip,10,600);return startAuth(request,env);}
  if(path==='/api/auth/callback'&&request.method==='GET')return finishAuth(request,env);
  if(path==='/api/account'&&request.method==='GET'){const owner=await account(request,env);return json({id:owner.id,login:owner.login});}
  if(path==='/api/auth/logout'&&request.method==='POST'){sameOrigin(request,env);return logout(request,env);}
  if(path==='/api/device/register'&&request.method==='POST'){
   await rate(env,'v5-register-ip:'+ip,120,60);await rate(env,'v5-register-token:'+await hash(bearer),45,60);
   return json(await registerDevice(env,await body(request),bearer));
  }
  if((path==='/api/restore/context'||path==='/api/restore/approve'||path==='/api/admin/recovery/approve')&&request.method==='POST'){
   sameOrigin(request,env);await rate(env,'v5-recovery-ip:'+ip,15,600);
   const actor=path.startsWith('/api/admin/')?await requireAdmin(request,env):await phoneSession(request,env);
   assert(actor,401,'original_phone_required');const input=await body(request);
   return json(await (path.endsWith('/context')?recoveryContext(env,input.recovery_code,actor):approveRecovery(env,input,actor)));
  }
  if(path==='/api/device/pair'&&request.method==='POST'){
   await rate(env,'v5-init:'+ip,60,60);return json(await pairDevice(env,await body(request),bearer));
  }
  if(path==='/api/device/pair/cancel'&&request.method==='POST'){
   const dev=await authenticatedDevice(env,bearer);await rate(env,'v5-cancel:'+dev.id,30,60);
   const input=await body(request);
   assert(input.installation_id===dev.installation_id&&input.package==='app.velora.tv',400,'invalid_device_request');
   const access=await deviceGrants(env,dev);
   if(access.grants.plus)return json({status:'active',access_expires_at:access.expires});
   // Pairing cancellation never deletes grants or billing references. A later
   // verified payment remains authoritative and overrides canceled in status.
   await env.DB.batch([
    env.DB.prepare('UPDATE v5_devices SET canceled_at=?,pair_generation=pair_generation+1 WHERE id=?').bind(Math.floor(Date.now()/1000),dev.id),
    env.DB.prepare('UPDATE v5_pairings SET expires_at=0,consumed_at=? WHERE device_id=?').bind(Math.floor(Date.now()/1000),dev.id)
   ]);
   const attempts=(await env.DB.prepare("SELECT * FROM v5_checkout_attempts WHERE device_id=? AND mode=? AND state='pending' AND session_id IS NOT NULL").bind(dev.id,env.PAYMENTS_MODE).all()).results;
   for(const attempt of attempts){
    const stripe=stripeClient(env);assert((await stripe.accounts.retrieve()).id===env.STRIPE_ACCOUNT_ID,503,'stripe_account_mismatch');
    const session=await stripe.checkout.sessions.retrieve(attempt.session_id);
    if(session.status==='open')await stripe.checkout.sessions.expire(session.id);
    // Complete or raced sessions remain pending for authoritative webhook processing.
    if(session.status==='open'||session.status==='expired')await env.DB.prepare("UPDATE v5_checkout_attempts SET state='expired' WHERE id=? AND state='pending'").bind(attempt.id).run();
   }
   const current=await deviceGrants(env,dev);
   return json({status:current.grants.plus?'active':'canceled',access_expires_at:current.expires});
  }
  if(path==='/api/entitlements/keys'&&request.method==='GET')return json(await publicKeys(env));
  if(path==='/api/device/status'||path==='/api/device/entitlements'){
   assert(request.method==='GET',405,'method_not_allowed');
   const dev=await authenticatedDevice(env,bearer);await rate(env,'v5-device:'+dev.id,90,60);
   if(path.endsWith('/entitlements'))return json(await signedEntitlements(env,dev));
   const status=await deviceStatus(env,bearer),access=await deviceGrants(env,dev);
   if(access.grants.plus){status.status='active';status.access_type=access.rows.find(x=>x.sku==='plus'&&x.kind==='lifetime')?'lifetime':access.rows.find(x=>x.sku==='plus'&&x.kind==='complimentary')?'complimentary':'monthly';status.access_expires_at=access.expires;status.refresh_after=Math.min(Math.floor(Date.now()/1000)+600,access.expires??Number.MAX_SAFE_INTEGER);}
   if(!access.grants.plus){const past=await env.DB.prepare("SELECT expires_at FROM v5_grants WHERE device_id=? AND mode=? AND sku='plus' ORDER BY expires_at DESC LIMIT 1").bind(dev.id,env.PAYMENTS_MODE).first();if(past){status.status='expired';status.access_expires_at=past.expires_at;}}
   const billing=await env.DB.prepare('SELECT subscription_status,cancel_at_period_end,paid_through FROM v5_checkout_attempts WHERE COALESCE(access_device_id,device_id)=? AND mode=? AND subscription_id IS NOT NULL ORDER BY created_at DESC LIMIT 1').bind(dev.id,env.PAYMENTS_MODE).first();if(billing){status.subscription_status=billing.subscription_status;status.cancel_at_period_end=!!billing.cancel_at_period_end;status.paid_through=billing.paid_through;}
   return json(status);
  }
  if((path==='/api/relink/request'||path==='/api/admin/relink/approve')&&request.method==='POST'){
   sameOrigin(request,env);let owner;
   if(path==='/api/relink/request'){const phone=await phoneSession(request,env);assert(phone,401,'pairing_required');owner={id:phone.account_id};}
   else owner=await requireAdmin(request,env);
   await rate(env,'relink:'+owner.id,10,600);
   const input=await body(request);return json(await (path==='/api/relink/request'?requestRelink:approveRelink)(env,owner,input));
  }
  if(path==='/api/admin/complimentary'&&request.method==='POST'){
   sameOrigin(request,env);const owner=await requireAdmin(request,env);await rate(env,'v5-admin:'+owner.id,30,60);
   return json(await complimentary(env,owner,await body(request)));
  }
  if(path==='/api/stripe/webhook'&&request.method==='POST')return json(await monthlyWebhook(request,env));
  if(path==='/api/purchase/status'&&request.method==='GET'){await rate(env,'legacy-receipt:'+ip,60,60);return json(await legacyReceipt(env,url.searchParams.get('session_id')));}
  if(path==='/api/purchase/context'&&request.method==='GET'){
   const phone=await phoneSession(request,env);assert(phone,401,'pairing_required');
   const dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE id=?').bind(phone.id).first();
   const access=await deviceGrants(env,dev);
   return json({device_number:dev.installation_id,active:access.grants.plus,access_expires_at:access.expires,purchases_enabled:env.PURCHASES_ENABLED==='true'});
  }
  if(path==='/api/checkout'&&request.method==='POST'){
   sameOrigin(request,env);await rate(env,'v5-checkout-ip:'+ip,10,600);
   assert(env.PURCHASES_ENABLED==='true'&&(env.PAYMENTS_MODE==='test'||env.LIVE_PAYMENTS_APPROVED==='true'),503,'purchases_disabled');
   await signingMaterial(env);
   const input=await body(request);let phone;
   if(input.pair_code)phone=await authorizePhone(request,env,input.pair_code);
   else{const known=await phoneSession(request,env);assert(known,401,'pairing_required');phone={owner:{id:known.account_id},deviceId:known.id};}
   const extra=phone.cookie?{'Set-Cookie':phone.cookie}:{};
   try{return json(await monthlyCheckout(env,phone.owner,phone.deviceId),200,extra);}
   catch(error){return json({error:error instanceof HttpError?error.message:'service_unavailable'},error instanceof HttpError?error.status:503,extra);}
  }
  if(path==='/api/billing/portal'&&request.method==='POST'){
   sameOrigin(request,env);
   await rate(env,'v5-portal-ip:'+ip,15,600);
   const input=await body(request);let phone=await phoneSession(request,env),sessionCookieValue;
   if(input.pair_code){const authorized=await authorizePhone(request,env,input.pair_code);phone={id:authorized.deviceId,account_id:authorized.owner.id};sessionCookieValue=authorized.cookie;}
   if(!phone&&env.STRIPE_PORTAL_LOGIN_URL){
    const login=new URL(env.STRIPE_PORTAL_LOGIN_URL);assert(login.origin==='https://billing.stripe.com'&&login.pathname.startsWith('/p/login/'),503,'invalid_portal_login_url');return json({url:login.href});
   }
   assert(phone?.account_id,401,'pairing_required');
   const owner={id:phone.account_id};await rate(env,'v5-portal:'+phone.id,10,600);
   const attempts=(await env.DB.prepare('SELECT * FROM v5_checkout_attempts WHERE COALESCE(access_device_id,device_id)=? AND mode=? AND subscription_id IS NOT NULL').bind(phone.id,env.PAYMENTS_MODE).all()).results;
   assert(attempts.length,409,'no_subscription_found');const stripe=stripeClient(env);
   let chosen;for(const a of attempts){const sub=await stripe.subscriptions.retrieve(a.subscription_id);if(!['canceled','incomplete_expired'].includes(sub.status)){assert(!chosen,409,'contact_support_for_billing');chosen=a;}}chosen=chosen||attempts.at(-1);
   assert((await stripe.accounts.retrieve()).id===env.STRIPE_ACCOUNT_ID,503,'stripe_account_mismatch');
   const sub=await stripe.subscriptions.retrieve(chosen.subscription_id);assert(sub.metadata?.account_id===owner.id&&sub.livemode===(env.PAYMENTS_MODE==='live'),409,'subscription_mismatch');
   const customer=typeof sub.customer==='string'?sub.customer:sub.customer?.id;assert(customer,409,'billing_customer_missing');
   return json(await stripe.billingPortal.sessions.create({customer,return_url:env.SITE_ORIGIN+'/buy'}),200,sessionCookieValue?{'Set-Cookie':sessionCookieValue}:{});
  }
  if(path.startsWith('/admin')||path.startsWith('/api/admin/')){
   const owner=await requireAdmin(request,env);
   await rate(env,'v5-admin-read:'+owner.id,60,60);
   if(path==='/api/admin/device'&&request.method==='GET'){
    const dev=await env.DB.prepare('SELECT id,installation_id,account_id,created_at,revoked_at,canceled_at FROM v5_devices WHERE installation_id=?').bind(url.searchParams.get('device_number')).first();assert(dev,404,'device_not_found');
    const grants=(await env.DB.prepare('SELECT kind,sku,mode,expires_at,revoked_at FROM v5_grants WHERE device_id=? AND mode=?').bind(dev.id,env.PAYMENTS_MODE).all()).results;
    const billing=(await env.DB.prepare('SELECT id,subscription_id,state,subscription_status,cancel_at_period_end,paid_through FROM v5_checkout_attempts WHERE COALESCE(access_device_id,device_id)=? AND mode=?').bind(dev.id,env.PAYMENTS_MODE).all()).results;
    const audit=(await env.DB.prepare('SELECT actor,action,reason,created_at FROM v5_audit WHERE device_id=? ORDER BY created_at DESC LIMIT 50').bind(dev.id).all()).results;
    const access=await deviceGrants(env,dev),monthly=grants.filter(g=>g.kind==='monthly'&&!g.revoked_at).map(g=>g.expires_at||0);
    return json({device:dev,access:{...access.grants,type:access.rows.some(g=>g.sku==='plus'&&g.kind==='lifetime')?'lifetime':access.rows.some(g=>g.sku==='plus'&&g.kind==='complimentary')?'complimentary':access.grants.plus?'monthly':'none',status:dev.revoked_at?'revoked':access.grants.plus?'active':grants.length?'expired':'unpaid',paid_through:monthly.length?Math.max(...monthly):null},grants,billing,audit});
   }
  }
  if(path==='/manage'){const target=new URL('/buy',env.SITE_ORIGIN);target.searchParams.set('manage','1');const code=url.searchParams.get('pair');if(code)target.searchParams.set('pair',code);return new Response(null,{status:302,headers:{Location:target.pathname+target.search,'Cache-Control':'no-store'}});}
  if(path==='/home'||path.startsWith('/home/'))return new Response('Not found',{status:404});
  if(path==='')return new Response(null,{status:302,headers:{Location:'/buy'}});
  if(path.startsWith('/api/'))throw new HttpError(404,'not_found');
  assert(env.ASSETS,503,'assets_not_configured');const asset=await env.ASSETS.fetch(request);if(path.startsWith('/admin')){const headers=new Headers(asset.headers);headers.set('Cache-Control','no-store');headers.set('X-Frame-Options','DENY');return new Response(asset.body,{status:asset.status,headers});}return asset;
 }catch(error){return json({error:error instanceof HttpError?error.message:'service_unavailable'},error instanceof HttpError?error.status:503);}
}};
