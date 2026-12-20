import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';import {database} from './helpers.mjs';import {pairDevice,claimPair} from '../backend/pairing.mjs';import {requestRelink,approveRelink} from '../backend/relink.mjs';
test('owner-approved replacement moves grants once and revokes old credential',async()=>{
 const DB=database();for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())if(!f.startsWith('0000'))DB.raw.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const env={DB,PAYMENTS_MODE:'test',PAIRING_SECRET:'local-test-secret-01234567890123456789',ADMIN_GITHUB_IDS:'123'};
 const old=await pairDevice(env,{installation_id:'AAAA-BBBB-CCCC-DDDD',package:'app.velora.tv'},'a'.repeat(64));await claimPair(env,'owner',old.pair_code);
 const next=await pairDevice(env,{installation_id:'1111-2222-3333-4444',package:'app.velora.tv'},'b'.repeat(64));
 await DB.prepare("INSERT INTO v5_grants VALUES('grant',?,'test','lifetime','plus',NULL,NULL,'evidence',1)").bind(old.device_id).run();
 await assert.rejects(requestRelink(env,{id:'other'},{device_number:'AAAA-BBBB-CCCC-DDDD',pair_code:next.pair_code,reason:'Replacement TV'}));
 const r=await requestRelink(env,{id:'owner'},{device_number:'AAAA-BBBB-CCCC-DDDD',pair_code:next.pair_code,reason:'Replacement TV'});
 await assert.rejects(approveRelink(env,{id:'bad',github_id:'999'},r));
 await approveRelink(env,{id:'admin',github_id:'123'},r);await assert.rejects(approveRelink(env,{id:'admin',github_id:'123'},r));
 assert.equal((await DB.prepare("SELECT device_id FROM v5_grants WHERE id='grant'").first()).device_id,next.device_id);
 assert.ok((await DB.prepare('SELECT revoked_at FROM v5_devices WHERE id=?').bind(old.device_id).first()).revoked_at);
 assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM v5_audit').first()).n,1);
});
