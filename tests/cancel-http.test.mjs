import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {database} from './helpers.mjs';import {claimPair} from '../backend/pairing.mjs';import worker from '../backend/worker.mjs';
test('HTTP cancel invalidates old code, persists status and permits a fresh QR',async()=>{
 const DB=database();for(const name of ['0001_device_pairing','0002_grants','0003_pair_cancel','0004_checkout','0005_webhooks','0006_relink','0007_phone_sessions','0008_invoice_payments','0009_signing_keys','0010_subscription_status'])DB.raw.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
 const env={DB,SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'test',PAIRING_SECRET:'local-fixture-secret-01234567890123456789'},bearer='c'.repeat(64),input={installation_id:'AAAA-BBBB-CCCC-DDDD',package:'app.velora.tv'};
 const request=(path,data)=>new Request(env.SITE_ORIGIN+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
 const a=await (await worker.fetch(request('/api/device/pair',input),env)).json();
 assert.equal((await (await worker.fetch(request('/api/device/pair/cancel',input),env)).json()).status,'canceled');
 assert.equal((await (await worker.fetch(request('/api/device/status'),env)).json()).status,'canceled');
 const b=await (await worker.fetch(request('/api/device/pair',input),env)).json();assert.notEqual(a.pair_code,b.pair_code);
 assert.equal((await (await worker.fetch(request('/api/device/status'),env)).json()).status,'waiting_for_connection');
 assert.equal((await worker.fetch(request('/api/device/entitlements'),env)).status,409);
 await claimPair(env,'owner',b.pair_code);
 await worker.fetch(request('/api/device/pair/cancel',input),env);
 const c=await (await worker.fetch(request('/api/device/pair',input),env)).json();assert.notEqual(c.pair_code,b.pair_code);
 await assert.rejects(claimPair(env,'intruder',c.pair_code));
 await claimPair(env,'owner',c.pair_code);
 const dev=await DB.prepare('SELECT * FROM v5_devices WHERE id=?').bind(c.device_id).first();assert.equal(dev.account_id,'owner');

});
