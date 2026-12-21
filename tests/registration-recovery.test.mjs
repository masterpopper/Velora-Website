import test from 'node:test';import assert from 'node:assert/strict';
import {database} from './helpers.mjs';import worker from '../backend/worker.mjs';import {ensureSchema} from '../backend/schema.mjs';import {hash,now} from '../backend/security.mjs';
const fresh=()=>({DB:database(),SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'live',ADMIN_PASSWORD:'local-fixture-only-long-admin-password'});
const input=hint=>({package:'app.velora.tv',device_hint:hint});
function request(env,path,body,bearer,cookie,origin=env.SITE_ORIGIN){return worker.fetch(new Request(env.SITE_ORIGIN+path,{method:body?'POST':'GET',headers:{Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(bearer?{Authorization:'Bearer '+bearer}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);}
async function register(env,hint,bearer,extra={}){const r=await request(env,'/api/device/register',{...input(hint),...extra},bearer);return {status:r.status,...await r.json()};}
test('server numbers are stable on lost response and distinct across installations; hints never confer access',async()=>{
 const env=fresh(),a='a'.repeat(64),b='b'.repeat(64),hint='1'.repeat(64);
 const [first,retry]=await Promise.all([register(env,hint,a),register(env,hint,a)]);assert.equal(first.status,'registered');assert.deepEqual(first,retry);assert.match(first.device_number,/^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
 const second=await register(env,'2'.repeat(64),b);assert.notEqual(second.device_number,first.device_number);assert.equal((await register(env,null,b)).device_number,second.device_number);
 const recovery=await register(env,hint,'c'.repeat(64));assert.equal(recovery.status,'recovery_required');assert.equal(recovery.device_number,first.device_number);assert.match(recovery.manual_code,/^\d{8}$/);assert.match(recovery.recovery_code,/^[a-f0-9]{32}$/);assert.equal((await register(env,hint,'c'.repeat(64))).recovery_code,recovery.recovery_code);
 assert.equal((await request(env,'/api/device/status',null,'c'.repeat(64))).status,401);assert.equal((await request(env,'/api/device/entitlements',null,'c'.repeat(64))).status,401);
 assert.equal((await register(env,hint,'d'.repeat(64),{installation_id:first.device_number})).status,401);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM v5_devices').first()).n,2);
});
test('old authenticated install retains number; owner phone recovery rotates atomically and preserves grants',async()=>{
 const env=fresh(),a='a'.repeat(64),next='b'.repeat(64),hint='3'.repeat(64);await ensureSchema(env.DB);
 const pair=await (await request(env,'/api/device/pair',{installation_id:'AAAA-BBBB-CCCC-DDDD',package:'app.velora.tv'},a)).json();
 const before=await register(env,hint,a,{installation_id:'AAAA-BBBB-CCCC-DDDD'});assert.equal(before.device_id,pair.device_id);assert.equal(before.device_number,'AAAA-BBBB-CCCC-DDDD');
 await env.DB.prepare("INSERT INTO v5_grants VALUES('lifetime',?,'live','lifetime','plus',NULL,NULL,'proof',1)").bind(pair.device_id).run();
 await env.DB.prepare("INSERT INTO v5_grants VALUES('theme',?,'live','lifetime','theme_pack',NULL,NULL,'theme-proof',1)").bind(pair.device_id).run();
 const raw='f'.repeat(64);await env.DB.prepare('INSERT INTO v5_phone_sessions(hash,device_id,expires_at) VALUES(?,?,?)').bind(await hash('live:'+raw),pair.device_id,now()+1000).run();const cookie='__Host-velora_phone='+raw;
 const recovery=await register(env,hint,next);const approve={recovery_code:recovery.manual_code,reason:'Verified original phone reinstall'};
 assert.equal((await request(env,'/api/restore/approve',approve)).status,401);
 assert.equal((await request(env,'/api/restore/approve',approve,null,cookie,'https://attacker.invalid')).status,403);
 const context=await request(env,'/api/restore/context',{recovery_code:recovery.recovery_code},null,cookie);assert.equal(context.status,200);assert.equal((await context.json()).device_number,before.device_number);
 assert.equal((await request(env,'/api/restore/approve',approve,null,cookie)).status,200);
 const after=await register(env,hint,next);assert.equal(after.status,'registered');assert.equal(after.device_id,before.device_id);assert.equal(after.device_number,before.device_number);
 assert.equal((await request(env,'/api/device/status',null,a)).status,401);assert.equal((await request(env,'/api/device/status',null,next)).status,200);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM v5_grants WHERE device_id=? AND revoked_at IS NULL').bind(pair.device_id).first()).n,2);
 assert.equal((await request(env,'/api/restore/approve',approve,null,cookie)).status,409);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM v5_audit WHERE action=?').bind('approve_reinstall').first()).n,1);
});
test('admin recovery requires correct searched device and password session; expired and stale requests fail closed',async()=>{
 const env=fresh(),hint='4'.repeat(64),old='a'.repeat(64),next='b'.repeat(64),another='c'.repeat(64);const dev=await register(env,hint,old);const r=await register(env,hint,next),stale=await register(env,hint,another);
 const login=await request(env,'/api/admin/login',{password:env.ADMIN_PASSWORD});const cookie=login.headers.get('set-cookie').split(';')[0];
 const body={recovery_code:r.recovery_code,reason:'Owner verified identity',device_number:'1111-2222-3333-4444'};
 assert.equal((await request(env,'/api/admin/recovery/approve',body,null,cookie)).status,409);body.device_number=dev.device_number;
 assert.equal((await request(env,'/api/admin/recovery/approve',body)).status,401);
 assert.equal((await request(env,'/api/admin/recovery/approve',body,null,cookie)).status,200);
 assert.equal((await request(env,'/api/admin/recovery/approve',{...body,recovery_code:stale.recovery_code},null,cookie)).status,409);
 const pending=await register(env,hint,'d'.repeat(64));await env.DB.prepare('UPDATE v5_device_recoveries SET expires_at=0 WHERE code_hash=?').bind(await hash(pending.recovery_code)).run();
 assert.equal((await request(env,'/api/admin/recovery/approve',{...body,recovery_code:pending.recovery_code},null,cookie)).status,409);
 const renewed=await register(env,hint,'d'.repeat(64));assert.notEqual(renewed.recovery_code,pending.recovery_code);
});
test('simultaneous same-hint installs allocate one row; wrong original phone and credential flooding are rejected',async()=>{
 const env=fresh(),hint='5'.repeat(64),a='a'.repeat(64),b='b'.repeat(64);
 const results=await Promise.all([register(env,hint,a),register(env,hint,b)]);
 assert.equal(results.filter(r=>r.status==='registered').length,1);assert.equal(results.filter(r=>r.status==='recovery_required').length,1);
 assert.equal(results[0].device_number,results[1].device_number);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM v5_devices').first()).n,1);
 const other=await register(env,'6'.repeat(64),'c'.repeat(64)),raw='e'.repeat(64);
 await env.DB.prepare('INSERT INTO v5_phone_sessions(hash,device_id,expires_at) VALUES(?,?,?)').bind(await hash('live:'+raw),other.device_id,now()+1000).run();
 const recovery=results.find(r=>r.status==='recovery_required');
 assert.equal((await request(env,'/api/restore/approve',{recovery_code:recovery.recovery_code,reason:'Incorrect owner phone'},null,'__Host-velora_phone='+raw)).status,403);
 let rate;for(let i=0;i<46;i++){rate=await register(env,'6'.repeat(64),'c'.repeat(64));if(rate.status===429)break;}assert.equal(rate.status,429);
});

