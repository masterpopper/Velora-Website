import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';import Stripe from 'stripe';import {generateKeyPair,exportJWK,jwtVerify} from 'jose';import {database} from './helpers.mjs';import worker from '../backend/worker.mjs';import {hash,now} from '../backend/security.mjs';
test('actual HTTP handler: pairing -> Checkout -> signed webhook -> correct TV JWT and billing portal; admin isolation',async()=>{
 const DB=database();for(const f of ["0000_auth.sql", "0001_device_pairing.sql", "0002_grants.sql", "0003_pair_cancel.sql", "0004_checkout.sql", "0005_webhooks.sql", "0006_relink.sql", "0007_phone_sessions.sql", "0008_invoice_payments.sql", "0009_signing_keys.sql", "0010_subscription_status.sql", "0011_admin_sessions.sql", "0012_registration_recovery.sql"])if(!f.startsWith('0000'))DB.raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const keys=await generateKeyPair('ES256',{extractable:true});
 const env={DB,SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'test',PURCHASES_ENABLED:'true',STRIPE_ACCOUNT_ID:'acct_fixture',STRIPE_SECRET_KEY:'sk_test_local_fixture',STRIPE_WEBHOOK_SECRET:'whsec_local_fixture',PLUS_PRICE_ID:'price_fixture',PLUS_PRODUCT_ID:'prod_fixture',PAIRING_SECRET:'local_fixture_only_01234567890123456789',ENTITLEMENT_KEY_ID:'fixture-key',ENTITLEMENT_PRIVATE_JWK:JSON.stringify(await exportJWK(keys.privateKey)),ENTITLEMENT_PUBLIC_JWK:JSON.stringify(await exportJWK(keys.publicKey)),ADMIN_GITHUB_IDS:'123',ADMIN_PASSWORD:'LOCAL-fixture-password-strong-0123456789'};
 let session,refunds=[],subscriptionStatus='active';const price={id:'price_fixture',product:'prod_fixture',active:true,livemode:false,currency:'usd',type:'recurring',recurring:{interval:'month',interval_count:1},unit_amount:500,billing_scheme:'per_unit'};
 const page=data=>({object:'list',data,has_more:false});let stripeCalls=0;
 const originalFetch=globalThis.fetch;globalThis.fetch=async(url,opts={})=>{
  stripeCalls++;const u=new URL(typeof url==='string'?url:url.url||url);assert.equal(u.hostname,'api.stripe.com');const path=u.pathname;
  let response;
  if(path==='/v1/account')response={id:'acct_fixture'};
  else if(path==='/v1/prices/price_fixture')response=price;
  else if(path==='/v1/checkout/sessions'&&opts.method==='POST'){
   const data=new URLSearchParams(String(opts.body));session={id:'cs_test_fixture',object:'checkout.session',mode:'subscription',livemode:false,status:'complete',subscription:'sub_fixture',url:'https://checkout.stripe.com/c/pay/fixture',client_reference_id:data.get('client_reference_id'),metadata:{attempt_id:data.get('metadata[attempt_id]'),device_id:data.get('metadata[device_id]'),account_id:data.get('metadata[account_id]')}};response=session;
  }else if(path==='/v1/checkout/sessions/cs_test_fixture')response=session;
  else if(path==='/v1/subscriptions/sub_fixture')response={id:'sub_fixture',status:subscriptionStatus,customer:'cus_fixture',livemode:false,metadata:session.metadata,items:page([{quantity:1,price}])};
  else if(path==='/v1/invoices/in_fixture')response={id:'in_fixture',parent:{subscription_details:{subscription:'sub_fixture'}}};
  else if(path==='/v1/invoices')response=page([{id:'in_fixture',status:'paid',amount_paid:500,currency:'usd',livemode:false}]);
  else if(path==='/v1/invoices/in_fixture/lines')response=page([{quantity:1,amount:500,currency:'usd',pricing:{price_details:{price:price.id,product:price.product}},period:{end:now()+3600}}]);
  else if(path==='/v1/invoice_payments')response=page([{status:'paid',payment:{type:'payment_intent',payment_intent:'pi_fixture'}}]);
  else if(path==='/v1/payment_intents/pi_fixture')response={id:'pi_fixture',status:'succeeded',amount_received:500,currency:'usd',livemode:false};
  else if(path==='/v1/charges')response=page([{id:'ch_fixture',amount_refunded:refunds.length?500:0}]);
  else if(path==='/v1/refunds')response=page(refunds);
  else if(path==='/v1/disputes')response=page([]);
  else if(path==='/v1/billing_portal/sessions')response={url:'https://billing.stripe.com/p/session/fixture'};
  else throw Error('Unexpected external request '+path);
  return new Response(JSON.stringify(response),{headers:{'Content-Type':'application/json'}});
 };
 const request=(path,{body,bearer,cookie}={})=>new Request(env.SITE_ORIGIN+path,{method:body?'POST':'GET',headers:{Origin:env.SITE_ORIGIN,...(body?{'Content-Type':'application/json'}:{}),...(bearer?{Authorization:'Bearer '+bearer}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
 try{
 const a=await (await worker.fetch(request('/api/device/pair',{body:{installation_id:'AAAA-BBBB-CCCC-DDDD',package:'app.velora.tv'},bearer:'a'.repeat(64)}),env)).json();
 const b=await (await worker.fetch(request('/api/device/pair',{body:{installation_id:'1111-2222-3333-4444',package:'app.velora.tv'},bearer:'b'.repeat(64)}),env)).json();
 assert.equal((await worker.fetch(request('/api/admin/device?device_number=AAAA-BBBB-CCCC-DDDD'),env)).status,401);
 const checkout=await worker.fetch(request('/api/checkout',{body:{pair_code:a.manual_code}}),env);const checkoutBody=await checkout.json();assert.equal(checkout.status,200,JSON.stringify(checkoutBody));assert.match(checkoutBody.url,/checkout.stripe.com/);
 const phoneCookie=checkout.headers.get('set-cookie').split(';')[0];
 assert.equal((await (await worker.fetch(request('/api/device/status',{bearer:'a'.repeat(64)}),env)).json()).status,'connected_waiting_for_purchase');
 const sdk=new Stripe('sk_test_local_fixture'),payload=JSON.stringify({id:'evt_http_paid',api_version:'2026-10-28.endive',type:'checkout.session.completed',livemode:false,data:{object:session}}),sig=sdk.webhooks.generateTestHeaderString({payload,secret:env.STRIPE_WEBHOOK_SECRET});
 const webhook=await worker.fetch(new Request(env.SITE_ORIGIN+'/api/stripe/webhook',{method:'POST',headers:{'stripe-signature':sig},body:payload}),env);assert.equal(webhook.status,200,await webhook.text());
 const status=await (await worker.fetch(request('/api/device/status',{bearer:'a'.repeat(64)}),env)).json();assert.equal(status.status,'active');
 const calls=stripeCalls;await worker.fetch(request('/api/device/status',{bearer:'a'.repeat(64)}),env);assert.equal(stripeCalls,calls);
 const proof=await (await worker.fetch(request('/api/device/entitlements',{bearer:'a'.repeat(64)}),env)).json();const jwt=await jwtVerify(proof.token,keys.publicKey,{issuer:env.SITE_ORIGIN,audience:'app.velora.tv.test',algorithms:['ES256']});assert.equal(jwt.payload.device_id,a.device_id);assert.equal(jwt.payload.entitlements.plus,true);
 assert.equal((await worker.fetch(request('/api/device/entitlements',{bearer:'b'.repeat(64)}),env)).status,409);
 const portal=await worker.fetch(request('/api/billing/portal',{body:{},cookie:phoneCookie}),env);assert.equal(portal.status,200);assert.match((await portal.json()).url,/billing.stripe.com/);
 const manageRedirect=await worker.fetch(request('/manage?pair='+a.pair_code),env);assert.equal(manageRedirect.status,302);assert.equal(manageRedirect.headers.get('location'),'/buy?manage=1&pair='+a.pair_code);
 const freshPair=await (await worker.fetch(request('/api/device/pair',{body:{installation_id:'AAAA-BBBB-CCCC-DDDD',package:'app.velora.tv'},bearer:'a'.repeat(64)}),env)).json();
 const freshPortal=await worker.fetch(request('/api/billing/portal',{body:{pair_code:freshPair.manual_code}}),env);assert.equal(freshPortal.status,200,await freshPortal.clone().text());assert.match((await freshPortal.json()).url,/billing.stripe.com/);assert.match(freshPortal.headers.get('set-cookie'),/__Host-velora_phone=/);
 const noAuthorization=await worker.fetch(request('/api/billing/portal',{body:{}}),env);assert.equal(noAuthorization.status,401);
 const duplicate=await worker.fetch(request('/api/checkout',{body:{pair_code:a.manual_code},cookie:phoneCookie}),env);assert.equal(duplicate.status,409);
 const adminReply=await worker.fetch(request('/api/admin/login',{body:{password:env.ADMIN_PASSWORD}}),env);assert.equal(adminReply.status,200);const adminCookie=adminReply.headers.get('set-cookie').split(';')[0];
 assert.equal((await worker.fetch(request('/api/admin/device?device_number=AAAA-BBBB-CCCC-DDDD',{cookie:adminCookie}),env)).status,200);
 const grant=await worker.fetch(request('/api/admin/complimentary',{body:{device_number:'1111-2222-3333-4444',action:'grant',reason:'Support owner device'},cookie:adminCookie}),env);assert.equal(grant.status,200);
 assert.equal((await (await worker.fetch(request('/api/device/status',{bearer:'b'.repeat(64)}),env)).json()).status,'active');
 refunds=[{status:'succeeded'}];
 const refundPayload=JSON.stringify({id:'evt_http_refunded',type:'charge.refunded',livemode:false,data:{object:{id:'ch_fixture',object:'charge',payment_intent:'pi_fixture'}}}),refundSig=sdk.webhooks.generateTestHeaderString({payload:refundPayload,secret:env.STRIPE_WEBHOOK_SECRET});
 const refundReply=await worker.fetch(new Request(env.SITE_ORIGIN+'/api/stripe/webhook',{method:'POST',headers:{'stripe-signature':refundSig},body:refundPayload}),env);assert.equal(refundReply.status,200,await refundReply.text());
 assert.equal((await (await worker.fetch(request('/api/device/status',{bearer:'a'.repeat(64)}),env)).json()).status,'expired');
 assert.equal((await (await worker.fetch(request('/api/device/status',{bearer:'b'.repeat(64)}),env)).json()).status,'active');

 }finally{globalThis.fetch=originalFetch;}
});
