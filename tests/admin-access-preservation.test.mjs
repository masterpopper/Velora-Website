import test from 'node:test';import assert from 'node:assert/strict';import {database} from './helpers.mjs';import {ensureSchema} from '../backend/schema.mjs';import {complimentary} from '../backend/admin.mjs';import {deviceGrants} from '../backend/entitlements.mjs';
test('complimentary controls never overwrite paid, lifetime or theme records',async()=>{
 const DB=database();await ensureSchema(DB);const env={DB,PAYMENTS_MODE:'live'};await DB.prepare('INSERT INTO v5_devices(id,installation_id,token_hash,account_id,created_at) VALUES(?,?,?,?,?)').bind('device','AAAA-BBBB-CCCC-DDDD','hash','owner',1).run();
 for(const [id,kind,sku,expiry] of [['paid','monthly','plus',Math.floor(Date.now()/1000)+3600],['life','lifetime','plus',null],['theme','lifetime','theme_pack',null]])await DB.prepare('INSERT INTO v5_grants VALUES(?,?,?,?,?,?,NULL,?,?)').bind(id,'device','live',kind,sku,expiry,id,1).run();
 const before=JSON.stringify((await DB.prepare("SELECT * FROM v5_grants WHERE kind!='complimentary' ORDER BY id").all()).results);
 const admin={id:'owner-password',admin_authenticated:true};await complimentary(env,admin,{device_number:'AAAA-BBBB-CCCC-DDDD',action:'grant',reason:'Owner device support'});await complimentary(env,admin,{device_number:'AAAA-BBBB-CCCC-DDDD',action:'revoke',reason:'End support access'});
 assert.equal(JSON.stringify((await DB.prepare("SELECT * FROM v5_grants WHERE kind!='complimentary' ORDER BY id").all()).results),before);
 const access=await deviceGrants(env,{id:'device',account_id:'owner'});assert.equal(access.grants.plus,true);assert.equal(access.grants.theme_pack,true);assert.equal(access.plus_expires_at,null);
 assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM v5_audit').first()).n,2);
});
