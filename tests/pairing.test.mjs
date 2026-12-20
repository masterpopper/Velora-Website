import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {database} from './helpers.mjs';import {pairDevice,claimPair,deviceStatus} from '../backend/pairing.mjs';
const input={installation_id:'0123-4567-89AB-CDEF',package:'app.velora.tv'};
function setup(){const DB=database();DB.raw.exec(readFileSync(new URL('../migrations/0001_device_pairing.sql',import.meta.url),'utf8'));DB.raw.exec(readFileSync(new URL('../migrations/0002_grants.sql',import.meta.url),'utf8'));DB.raw.exec(readFileSync(new URL('../migrations/0003_pair_cancel.sql',import.meta.url),'utf8'));return {DB,PAYMENTS_MODE:'test',PAIRING_SECRET:"local-only-test-secret-not-production-0123456789"};}
test('lost initial response retries safely; two devices remain isolated',async()=>{
 const env=setup(),bearer='a'.repeat(64),other='b'.repeat(64);
 const a=await pairDevice(env,input,bearer),retry=await pairDevice(env,input,bearer);
 assert.equal(a.device_id,retry.device_id);assert.equal(a.pair_code,retry.pair_code);assert.equal(a.manual_code,retry.manual_code);
 const b=await pairDevice(env,{...input,installation_id:'AAAA-BBBB-CCCC-DDDD'},other);
 assert.notEqual(a.device_id,b.device_id);assert.notEqual(a.pair_code,b.pair_code);
 await assert.rejects(pairDevice(env,input,other),/invalid_device/);
 assert.equal((await deviceStatus(env,bearer)).status,'waiting_for_connection');
 await claimPair(env,'owner',a.manual_code);
 assert.equal((await deviceStatus(env,bearer)).status,'connected_waiting_for_purchase');
 assert.equal((await deviceStatus(env,other)).status,'waiting_for_connection');
 await assert.rejects(pairDevice(env,input,bearer),/already_paired/);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM v5_devices').first()).n,2);
});
test('invalid alphabet and package rejected',async()=>{const env=setup();await assert.rejects(pairDevice(env,{...input,installation_id:'IIII-IIII-IIII-IIII'}));await assert.rejects(pairDevice(env,{...input,package:'other'}));});
