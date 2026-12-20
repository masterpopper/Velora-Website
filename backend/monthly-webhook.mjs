import {webhookStage} from './webhook-diagnostics.mjs';
import {legacyEvent} from './legacy-support.mjs';
import Stripe from 'stripe';
import {assert,now,token,boundedText,HttpError} from './security.mjs';
import {stripeClient} from './monthly-checkout.mjs';
const id=x=>typeof x==='string'?x:x?.id;
export const events=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed','invoice.voided','invoice.marked_uncollectible','charge.refunded','refund.created','refund.updated','refund.failed','charge.dispute.created','charge.dispute.updated','charge.dispute.closed']);
async function listAll(fn,params){const rows=[];let cursor;do{const p=await fn({...params,limit:100,...(cursor?{starting_after:cursor}:{})});rows.push(...p.data);assert(rows.length<=1000,503,'pagination_limit');cursor=p.has_more?p.data.at(-1)?.id:null;assert(!p.has_more||cursor,503,'pagination_invalid');}while(cursor);return rows;}
export async function processMonthlyEvent(env,stripe,event){
 assert(event.livemode===(env.PAYMENTS_MODE==='live')&&(!event.account||event.account===env.STRIPE_ACCOUNT_ID),400,'event_account_or_mode_rejected');
 if(!events.has(event.type))return {ignored:true};
 if(await webhookStage('duplicate_receipt',()=>env.DB.prepare('SELECT id FROM v5_webhook_events WHERE id=?').bind(event.id).first()))return {duplicate:true};
 assert((await webhookStage('stripe_account',()=>stripe.accounts.retrieve())).id===env.STRIPE_ACCOUNT_ID,503,'stripe_account_mismatch');
 const object=event.data.object;let paymentIntent=id(object.payment_intent);if(!paymentIntent&&object.charge)paymentIntent=id((await webhookStage('event_lookup',()=>stripe.charges.retrieve(id(object.charge)))).payment_intent);
 let mapped=paymentIntent?await webhookStage('attempt_lookup',()=>env.DB.prepare('SELECT attempt_id,invoice_id FROM v5_invoice_payments WHERE payment_intent=? AND mode=?').bind(paymentIntent,env.PAYMENTS_MODE).first()):null;
 let subscriptionId=event.type.startsWith('customer.subscription.')?object.id:id(object.subscription)||id(object.parent?.subscription_details?.subscription);
 let invoiceId=mapped?.invoice_id||(object.object==='invoice'?object.id:id(object.invoice));
 if(!invoiceId&&object.charge)invoiceId=id((await webhookStage('event_lookup',()=>stripe.charges.retrieve(id(object.charge)))).invoice);
 if(!invoiceId&&object.payment_intent){const charges=await webhookStage('event_lookup',()=>stripe.charges.list({payment_intent:id(object.payment_intent),limit:2}));assert(!charges.has_more,503,'ambiguous_charge');invoiceId=id(charges.data[0]?.invoice);}
 if(!subscriptionId&&invoiceId){const invoice=await webhookStage('event_lookup',()=>stripe.invoices.retrieve(invoiceId));subscriptionId=id(invoice.parent?.subscription_details?.subscription)||id(invoice.subscription);}
 let attempt=event.type.startsWith('checkout.session.')?await webhookStage('attempt_lookup',()=>env.DB.prepare('SELECT * FROM v5_checkout_attempts WHERE id=?').bind(object.metadata?.attempt_id||'').first()):null;
 if(!attempt&&mapped)attempt=await webhookStage('attempt_lookup',()=>env.DB.prepare('SELECT * FROM v5_checkout_attempts WHERE id=?').bind(mapped.attempt_id).first());
 if(!attempt&&subscriptionId)attempt=await webhookStage('attempt_lookup',()=>env.DB.prepare('SELECT * FROM v5_checkout_attempts WHERE subscription_id=?').bind(subscriptionId).first());
 if(!attempt&&subscriptionId){const sub=await webhookStage('subscription',()=>stripe.subscriptions.retrieve(subscriptionId));attempt=await webhookStage('attempt_lookup',()=>env.DB.prepare('SELECT * FROM v5_checkout_attempts WHERE id=?').bind(sub.metadata?.attempt_id||'').first());}
 if(!attempt)return webhookStage('legacy_fulfillment',()=>legacyEvent(env,stripe,event));
 assert(attempt.mode===env.PAYMENTS_MODE&&attempt.stripe_account===env.STRIPE_ACCOUNT_ID,409,'attempt_mode_mismatch');
 const lock=token();assert(await webhookStage('acquire_lock',()=>env.DB.prepare('UPDATE v5_checkout_attempts SET lock_token=?,lock_until=? WHERE id=? AND lock_until<? RETURNING id').bind(lock,now()+300,attempt.id,now()).first()),503,'attempt_busy_retry');
 try{
  assert(attempt.session_id,503,'checkout_binding_pending');
  const session=await webhookStage('session',()=>stripe.checkout.sessions.retrieve(attempt.session_id));
  await webhookStage('session',()=>assert(session.id===attempt.session_id&&session.mode==='subscription'&&session.livemode===event.livemode&&session.client_reference_id===attempt.id&&session.metadata?.attempt_id===attempt.id&&session.metadata?.device_id===attempt.device_id&&session.metadata?.account_id===attempt.account_id,409,'session_verification_failed'));
  subscriptionId=id(session.subscription);let paidThrough=0,subscriptionStatus=null,cancelAtEnd=false;const paymentMaps=[];
  if(subscriptionId){
   const sub=await webhookStage('subscription',()=>stripe.subscriptions.retrieve(subscriptionId));subscriptionStatus=sub.status||'unknown';cancelAtEnd=!!sub.cancel_at_period_end;
   assert(!attempt.subscription_id||attempt.subscription_id===sub.id,409,'subscription_mismatch');
   await webhookStage('subscription',()=>{const items=sub.items?.data||[];assert(sub.livemode===event.livemode&&sub.metadata?.attempt_id===attempt.id&&sub.metadata?.device_id===attempt.device_id&&sub.metadata?.account_id===attempt.account_id&&items.length===1&&!sub.items.has_more&&items[0].quantity===1&&items[0].price.id===attempt.price_id&&id(items[0].price.product)===attempt.product_id,409,'subscription_verification_failed');});
   const invoices=await webhookStage('invoices',()=>listAll(p=>stripe.invoices.list(p),{subscription:sub.id}));
   for(const invoice of invoices){
    if(invoice.status!=='paid'||invoice.amount_paid!==500||invoice.currency!=='usd'||invoice.livemode!==event.livemode)continue;
    const lines=await webhookStage('invoice_lines',()=>stripe.invoices.listLineItems(invoice.id,{limit:2}));assert(!lines.has_more&&lines.data.length===1,409,'invoice_lines_rejected');
    const line=lines.data[0],price=id(line.pricing?.price_details?.price)||line.price?.id,product=id(line.pricing?.price_details?.product)||id(line.price?.product);
    assert(price===attempt.price_id&&product===attempt.product_id&&line.quantity===1&&line.amount===500&&line.currency==='usd'&&Number.isSafeInteger(line.period?.end),409,'invoice_verification_failed');
    const payments=await webhookStage('invoice_payments',()=>listAll(p=>stripe.invoicePayments.list(p),{invoice:invoice.id}));let valid=false,blocked=false;
    for(const payment of payments){
     if(payment.status!=='paid'||payment.payment?.type!=='payment_intent')continue;
     const pi=await webhookStage('payment_intent',()=>stripe.paymentIntents.retrieve(id(payment.payment.payment_intent)));
     await webhookStage('payment_intent',()=>assert(pi.status==='succeeded'&&pi.currency==='usd'&&pi.livemode===event.livemode&&pi.amount_received===500,409,'invoice_payment_rejected'));
     paymentMaps.push({payment_intent:pi.id,invoice_id:invoice.id});
     const charges=await webhookStage('charges',()=>listAll(p=>stripe.charges.list(p),{payment_intent:pi.id}));
     assert(charges.length>0,409,'invoice_charge_missing');
     for(const charge of charges){
      const refunds=await webhookStage('refunds',()=>listAll(p=>stripe.refunds.list(p),{charge:charge.id})),disputes=await webhookStage('disputes',()=>listAll(p=>stripe.disputes.list(p),{charge:charge.id}));
      if(charge.refunded||charge.amount_refunded>0||refunds.some(r=>['succeeded','pending','requires_action'].includes(r.status))||disputes.some(d=>!['won','warning_closed'].includes(d.status)))blocked=true;
     }
     valid=true;
    }
    if(valid&&!blocked)paidThrough=Math.max(paidThrough,line.period.end);
   }
  }
  const source='subscription:'+env.PAYMENTS_MODE+':'+attempt.id;
  const updates=[env.DB.prepare('UPDATE v5_checkout_attempts SET subscription_id=?,state=?,subscription_status=?,cancel_at_period_end=?,paid_through=? WHERE id=? AND lock_token=?').bind(subscriptionId||null,subscriptionId?'subscribed':session.status==='expired'?'expired':'pending',subscriptionStatus,cancelAtEnd?1:0,paidThrough,attempt.id,lock),
   env.DB.prepare(`INSERT INTO v5_grants(id,device_id,mode,kind,sku,expires_at,source_ref,created_at) SELECT ?,(SELECT COALESCE(access_device_id,device_id) FROM v5_checkout_attempts WHERE id=?),?,'monthly','plus',?,?,? WHERE EXISTS(SELECT 1 FROM v5_checkout_attempts WHERE id=? AND lock_token=?) ON CONFLICT(source_ref) DO UPDATE SET device_id=excluded.device_id,expires_at=excluded.expires_at,revoked_at=NULL`).bind(crypto.randomUUID(),attempt.id,env.PAYMENTS_MODE,paidThrough,source,now(),attempt.id,lock),
   env.DB.prepare('INSERT OR IGNORE INTO v5_webhook_events SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM v5_checkout_attempts WHERE id=? AND lock_token=?)').bind(event.id,attempt.id,event.type,now(),attempt.id,lock)];
  for(const payment of paymentMaps)updates.push(env.DB.prepare('INSERT OR IGNORE INTO v5_invoice_payments(payment_intent,attempt_id,invoice_id,mode) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM v5_checkout_attempts WHERE id=? AND lock_token=?)').bind(payment.payment_intent,attempt.id,payment.invoice_id,env.PAYMENTS_MODE,attempt.id,lock));
  const result=await webhookStage('fulfillment',()=>env.DB.batch(updates));await webhookStage('fulfillment',()=>assert(result[0].meta.changes===1,503,'attempt_lock_lost'));return {received:true};
 }finally{await webhookStage('release_lock',()=>env.DB.prepare('UPDATE v5_checkout_attempts SET lock_token=NULL,lock_until=0 WHERE id=? AND lock_token=?').bind(attempt.id,lock).run());}
}
export async function monthlyWebhook(request,env,client){
 assert(env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'),503,'webhook_not_configured');
 const stripe=client||await webhookStage('stripe_client',()=>stripeClient(env)),raw=await webhookStage('raw_body',()=>boundedText(request,1048576));let event;
 try{event=await webhookStage('signature',()=>stripe.webhooks.constructEventAsync(raw,request.headers.get('stripe-signature')||'',env.STRIPE_WEBHOOK_SECRET,300,Stripe.createSubtleCryptoProvider()));}catch{throw new HttpError(400,'invalid_webhook_signature');}
 return webhookStage('event_validation',()=>processMonthlyEvent(env,stripe,event));
}
