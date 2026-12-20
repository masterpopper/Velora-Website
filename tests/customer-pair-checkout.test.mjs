import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';import {database} from './helpers.mjs';import {pairDevice} from '../backend/pairing.mjs';import worker from '../backend/worker.mjs';import {authorizePhone} from '../backend/phone.mjs';
test('customer checkout pairs without GitHub and retains protected retry session',async()=>{
 const DB=database();for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())if(!f.startsWith('0000'))DB.raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const env={DB,SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'test',PURCHASES_ENABLED:'false',PAIRING_SECRET:'local-fixture-secret-01234567890123456789'};
 const pair=await pairDevice(env,{installation_id:'AAAA-BBBB-CCCC-DDDD',package:'app.velora.tv'},'d'.repeat(64));
 const req=cookie=>new Request(env.SITE_ORIGIN+'/api/checkout',{method:'POST',headers:{Origin:env.SITE_ORIGIN,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify({pair_code:pair.manual_code})});
 const disabled=await worker.fetch(req(),env);assert.equal((await disabled.json()).error,'purchases_disabled');
 const first=await authorizePhone(req(),env,pair.manual_code);const cookie=first.cookie.split(';')[0];
 const retry=await authorizePhone(req(cookie),env,pair.manual_code);assert.equal(retry.deviceId,first.deviceId);
 await assert.rejects(authorizePhone(req(),env,pair.manual_code),/pair_code_used_or_expired/);
});
