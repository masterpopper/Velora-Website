import Stripe from 'stripe';
import {assert,now,HttpError} from './security.mjs';
import {deviceGrants} from './entitlements.mjs';
export function stripeClient(env){
 assert(['live','test'].includes(env.PAYMENTS_MODE),503,'payment_mode_not_configured');
 assert(new RegExp('^(sk|rk)_'+env.PAYMENTS_MODE+'_').test(env.STRIPE_SECRET_KEY||''),503,'stripe_key_mode_mismatch');
 return new Stripe(env.STRIPE_SECRET_KEY,{httpClient:Stripe.createFetchHttpClient(),timeout:8000,maxNetworkRetries:1});
}
export async function monthlyCheckout(env,owner,deviceId,client){
 assert(env.PURCHASES_ENABLED==='true'&&(env.PAYMENTS_MODE==='test'||env.LIVE_PAYMENTS_APPROVED==='true'),503,'purchases_disabled');
 const dev=await env.DB.prepare('SELECT * FROM v5_devices WHERE id=? AND account_id=? AND revoked_at IS NULL AND canceled_at IS NULL').bind(deviceId,owner.id).first();
 assert(dev,409,'device_not_paired');
 assert(!(await deviceGrants(env,dev)).grants.plus,409,'already_active');
 const stripe=client||stripeClient(env),live=env.PAYMENTS_MODE==='live';
 assert((await stripe.accounts.retrieve()).id===env.STRIPE_ACCOUNT_ID,503,'stripe_account_mismatch');
 const price=await stripe.prices.retrieve(env.PLUS_PRICE_ID);
 const product=typeof price.product==='string'?price.product:price.product?.id;
 assert(price.id===env.PLUS_PRICE_ID&&product===env.PLUS_PRODUCT_ID&&price.active&&price.livemode===live&&price.currency==='usd'&&price.type==='recurring'&&price.recurring?.interval==='month'&&price.recurring.interval_count===1&&price.unit_amount===500&&price.billing_scheme==='per_unit',503,'monthly_price_configuration_rejected');
 const existing=(await env.DB.prepare('SELECT subscription_id FROM v5_checkout_attempts WHERE COALESCE(access_device_id,device_id)=? AND mode=? AND subscription_id IS NOT NULL').bind(dev.id,env.PAYMENTS_MODE).all()).results;
 for(const old of existing){const subscription=await stripe.subscriptions.retrieve(old.subscription_id);assert(['canceled','incomplete_expired'].includes(subscription.status),409,'manage_existing_subscription');}
 const id=crypto.randomUUID();
 await env.DB.prepare(`INSERT OR IGNORE INTO v5_checkout_attempts(id,device_id,account_id,mode,stripe_account,price_id,product_id,created_at) VALUES(?,?,?,?,?,?,?,?)`)
 .bind(id,dev.id,owner.id,env.PAYMENTS_MODE,env.STRIPE_ACCOUNT_ID,price.id,product,now()).run();
 const attempt=await env.DB.prepare("SELECT * FROM v5_checkout_attempts WHERE device_id=? AND mode=? AND state='pending'").bind(dev.id,env.PAYMENTS_MODE).first();
 assert(attempt&&attempt.account_id===owner.id&&attempt.stripe_account===env.STRIPE_ACCOUNT_ID&&attempt.price_id===price.id&&attempt.product_id===product,409,'checkout_configuration_changed');
 if(attempt.checkout_url){
  const current=await stripe.checkout.sessions.retrieve(attempt.session_id);
  assert(current.status==='open',409,current.status==='complete'?'payment_processing':'checkout_expired');
  return {url:attempt.checkout_url,attempt_id:attempt.id};
 }
 const metadata={attempt_id:attempt.id,device_id:dev.id,account_id:owner.id};
 const session=await stripe.checkout.sessions.create({mode:'subscription',client_reference_id:attempt.id,line_items:[{price:price.id,quantity:1}],metadata,subscription_data:{metadata},
 success_url:env.SITE_ORIGIN+'/buy?checkout=returned',cancel_url:env.SITE_ORIGIN+'/buy?checkout=cancelled',allow_promotion_codes:false},
 {idempotencyKey:'velora-v5-'+env.PAYMENTS_MODE+'-'+attempt.id});
 assert(session.url?.startsWith('https://checkout.stripe.com/'),503,'invalid_checkout_url');
 await env.DB.prepare('UPDATE v5_checkout_attempts SET session_id=?,checkout_url=? WHERE id=?').bind(session.id,session.url,attempt.id).run();
 const stillConnected=await env.DB.prepare('SELECT canceled_at,revoked_at FROM v5_devices WHERE id=?').bind(dev.id).first();
 if(stillConnected?.canceled_at||stillConnected?.revoked_at){
  const current=await stripe.checkout.sessions.retrieve(session.id);
  if(current.status==='open')await stripe.checkout.sessions.expire(session.id);
  throw new HttpError(409,'pairing_canceled');
 }
 return {url:session.url,attempt_id:attempt.id};
}
