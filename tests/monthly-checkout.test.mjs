import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {database} from './helpers.mjs';import {monthlyCheckout} from '../backend/monthly-checkout.mjs';
test('monthly Checkout persists device association and retries with one attempt',async()=>{
 const DB=database();for(const file of ['0001_device_pairing','0002_grants','0003_pair_cancel','0004_checkout','0005_webhooks','0006_relink'])DB.raw.exec(readFileSync(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'));
 await DB.prepare('INSERT INTO v5_devices(id,installation_id,token_hash,account_id,created_at) VALUES(?,?,?,?,?)').bind('device','AAAA-BBBB-CCCC-DDDD','hash','owner',1).run();
 const env={DB,PAYMENTS_MODE:'test',PURCHASES_ENABLED:'true',SITE_ORIGIN:'https://veloratv.app',STRIPE_ACCOUNT_ID:'acct_fixture',PLUS_PRICE_ID:'price_fixture',PLUS_PRODUCT_ID:'prod_fixture'};
 let calls=0;
 const stripe={accounts:{retrieve:async()=>({id:'acct_fixture'})},prices:{retrieve:async()=>({id:'price_fixture',product:'prod_fixture',active:true,livemode:false,currency:'usd',type:'recurring',recurring:{interval:'month',interval_count:1},unit_amount:500,billing_scheme:'per_unit'})},checkout:{sessions:{retrieve:async()=>({status:'open'}),create:async data=>{calls++;assert.equal(data.mode,'subscription');assert.equal(data.metadata.device_id,'device');assert.equal(data.subscription_data.metadata.account_id,'owner');return {id:'cs_test_fixture',url:'https://checkout.stripe.com/c/pay/fixture'};}}}};
 const a=await monthlyCheckout(env,{id:'owner'},'device',stripe),b=await monthlyCheckout(env,{id:'owner'},'device',stripe);assert.equal(a.attempt_id,b.attempt_id);assert.equal(calls,1);
 await assert.rejects(monthlyCheckout(env,{id:'other'},'device',stripe),/device_not_paired/);
 env.PURCHASES_ENABLED='false';await assert.rejects(monthlyCheckout(env,{id:'owner'},'device',stripe),/purchases_disabled/);
});
