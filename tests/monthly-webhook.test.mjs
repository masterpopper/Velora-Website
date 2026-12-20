import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import Stripe from 'stripe';
import {database} from './helpers.mjs';import {monthlyCheckout} from '../backend/monthly-checkout.mjs';import {monthlyWebhook} from '../backend/monthly-webhook.mjs';import {deviceGrants} from '../backend/entitlements.mjs';
test('signed paid webhook grants only checkout TV, duplicates are idempotent, refunds remove monthly access',async()=>{
 const DB=database();for(const file of ['0001_device_pairing','0002_grants','0003_pair_cancel','0004_checkout','0005_webhooks','0006_relink','0007_phone_sessions','0008_invoice_payments','0009_signing_keys','0010_subscription_status'])DB.raw.exec(readFileSync(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'));
 for(const device of ['one','two'])await DB.prepare('INSERT INTO v5_devices(id,installation_id,token_hash,account_id,created_at) VALUES(?,?,?,?,?)').bind(device,device,device,'owner',1).run();
 const env={DB,PAYMENTS_MODE:'test',PURCHASES_ENABLED:'true',SITE_ORIGIN:'https://veloratv.app',STRIPE_ACCOUNT_ID:'acct_fixture',PLUS_PRICE_ID:'price_fixture',PLUS_PRODUCT_ID:'prod_fixture',STRIPE_WEBHOOK_SECRET:'whsec_local_fixture_only'};
 let session,refunds=[],disputes=[],paidThrough=Math.floor(Date.now()/1000)+3600;const price={id:'price_fixture',product:'prod_fixture',active:true,livemode:false,currency:'usd',type:'recurring',recurring:{interval:'month',interval_count:1},unit_amount:500,billing_scheme:'per_unit'};
 const page=data=>({data,has_more:false}),sdk=new Stripe('sk_test_local_fixture');
 const stripe={webhooks:sdk.webhooks,accounts:{retrieve:async()=>({id:'acct_fixture'})},prices:{retrieve:async()=>price},checkout:{sessions:{create:async data=>{session={...data,id:'cs_test_fixture',url:'https://checkout.stripe.com/c/pay/fixture',livemode:false,status:'complete',subscription:'sub_fixture'};return session;},retrieve:async()=>session}},
 subscriptions:{retrieve:async()=>({id:'sub_fixture',livemode:false,metadata:session.metadata,items:page([{quantity:1,price}])})},
 invoices:{list:async()=>page([{id:'in_fixture',status:'paid',amount_paid:500,currency:'usd',livemode:false}]),listLineItems:async()=>page([{quantity:1,amount:500,currency:'usd',pricing:{price_details:{price:price.id,product:price.product}},period:{end:paidThrough}}])},
 invoicePayments:{list:async()=>page([{status:'paid',payment:{type:'payment_intent',payment_intent:'pi_fixture'}}])},paymentIntents:{retrieve:async()=>({status:'succeeded',currency:'usd',livemode:false,amount_received:500,id:'pi_fixture'})},charges:{list:async()=>page([{id:'ch_fixture',amount_refunded:refunds.length?500:0}])},refunds:{list:async()=>page(refunds)},disputes:{list:async()=>page(disputes)}};
 await monthlyCheckout(env,{id:'owner'},'one',stripe);
 async function deliver(eventId,tamper=false,type='checkout.session.completed'){const object=type.startsWith('invoice.')?{id:'in_fixture',object:'invoice',parent:{subscription_details:{subscription:'sub_fixture'}}}:type.startsWith('customer.subscription.')?{id:'sub_fixture',object:'subscription'}:session;const payload=JSON.stringify({id:eventId,type,livemode:false,data:{object}}),sig=sdk.webhooks.generateTestHeaderString({payload,secret:env.STRIPE_WEBHOOK_SECRET});return monthlyWebhook(new Request(env.SITE_ORIGIN+'/api/stripe/webhook',{method:'POST',headers:{'stripe-signature':sig},body:payload+(tamper?' ':'')}),env,stripe);}
 await assert.rejects(deliver('evt_invalid',true),/invalid_webhook_signature/);
 await deliver('evt_paid');assert.equal((await deviceGrants(env,{id:'one'})).grants.plus,true);assert.equal((await deviceGrants(env,{id:'two'})).grants.plus,false);
 assert.deepEqual(await deliver('evt_paid'),{duplicate:true});
 const firstExpiry=(await deviceGrants(env,{id:'one'})).expires;
 paidThrough+=3600;await deliver('evt_renewal');assert.ok((await deviceGrants(env,{id:'one'})).expires>firstExpiry);
 // An older event is reconciled from current resources, never its snapshot.
 await deliver('evt_stale_success');assert.equal((await deviceGrants(env,{id:'one'})).expires,paidThrough);
 // Actual failure/cancellation event types reconcile current paid resources.
 session.status='complete';await deliver('evt_failed_renewal',false,'invoice.payment_failed');assert.equal((await deviceGrants(env,{id:'one'})).grants.plus,true);await deliver('evt_cancel',false,'customer.subscription.deleted');assert.equal((await deviceGrants(env,{id:'one'})).grants.plus,true);
 disputes=[{status:'needs_response'}];await deliver('evt_dispute');assert.equal((await deviceGrants(env,{id:'one'})).grants.plus,false);
 disputes=[{status:'won'}];await deliver('evt_dispute_won');assert.equal((await deviceGrants(env,{id:'one'})).grants.plus,true);
 paidThrough=Math.floor(Date.now()/1000)-1;await deliver('evt_expiry');assert.equal((await deviceGrants(env,{id:'one'})).grants.plus,false);
 paidThrough=Math.floor(Date.now()/1000)+3600;
 refunds=[{status:'succeeded'}];await deliver('evt_later');assert.equal((await deviceGrants(env,{id:'one'})).grants.plus,false);
});
