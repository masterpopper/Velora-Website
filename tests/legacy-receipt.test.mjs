import test from 'node:test';import assert from 'node:assert/strict';import {database} from './helpers.mjs';import worker from '../backend/worker.mjs';
test('previous paid receipt remains readable without exposing new one-time checkout',async()=>{
 const DB=database();DB.raw.exec('CREATE TABLE orders(id TEXT PRIMARY KEY,sku TEXT,state TEXT,mode TEXT,price_id TEXT,product_id TEXT,session_id TEXT,updated_at INTEGER)');
 await DB.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?)').bind('legacy','theme_pack','active','test','old_price','old_product','cs_test_previous',Math.floor(Date.now()/1000)).run();
 const env={DB,SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'test',PURCHASES_ENABLED:'true',THEME_DELIVERY_CODE:'123456',STRIPE_ACCOUNT_ID:'acct_fixture',STRIPE_WEBHOOK_SECRET:'whsec_local_fixture'};
 const receipt=await worker.fetch(new Request(env.SITE_ORIGIN+'/api/purchase/status?session_id=cs_test_previous'),env);assert.deepEqual(await receipt.json(),{status:'paid',sku:'theme_pack',code:'123456'});
 const oldCheckout=await worker.fetch(new Request(env.SITE_ORIGIN+'/api/checkout',{method:'POST',headers:{Origin:env.SITE_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({sku:'theme_pack'})}),env);assert.equal(oldCheckout.status,401);
});

