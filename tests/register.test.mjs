import test from 'node:test';import assert from 'node:assert/strict';import {database} from './helpers.mjs';import worker from '../backend/worker.mjs';
test('standalone register is idempotent without pairing, grant or ownership change',async()=>{
 const DB=database(),env={DB,SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'test'};
 const request=(id,bearer)=>new Request(env.SITE_ORIGIN+'/api/device/register',{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify({installation_id:id,package:'app.velora.tv'})});
 const replies=await Promise.all([worker.fetch(request('AAAA-BBBB-CCCC-DDDD','a'.repeat(64)),env),worker.fetch(request('AAAA-BBBB-CCCC-DDDD','a'.repeat(64)),env),worker.fetch(request('1111-2222-3333-4444','b'.repeat(64)),env)]);
 const [a,retry,b]=await Promise.all(replies.map(r=>r.json()));assert.deepEqual(a,retry);assert.notEqual(a.device_id,b.device_id);assert.equal(a.device_number,'AAAA-BBBB-CCCC-DDDD');
 assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM v5_pairings').first()).n,0);assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM v5_grants').first()).n,0);
 await DB.prepare('UPDATE v5_devices SET account_id=? WHERE id=?').bind('existing-owner',a.device_id).run();await worker.fetch(request('AAAA-BBBB-CCCC-DDDD','a'.repeat(64)),env);assert.equal((await DB.prepare('SELECT account_id FROM v5_devices WHERE id=?').bind(a.device_id).first()).account_id,'existing-owner');
 const wrong=await worker.fetch(request('AAAA-BBBB-CCCC-DDDD','c'.repeat(64)),env);assert.equal(wrong.status,401);assert.equal((await wrong.json()).error,'invalid_device');
 await DB.prepare('UPDATE v5_devices SET revoked_at=1 WHERE id=?').bind(a.device_id).run();assert.equal((await (await worker.fetch(request('AAAA-BBBB-CCCC-DDDD','a'.repeat(64)),env)).json()).error,'device_revoked');
});
