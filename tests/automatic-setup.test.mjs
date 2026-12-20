import test from 'node:test';import assert from 'node:assert/strict';import {database} from './helpers.mjs';import {ensureSchema} from '../backend/schema.mjs';import {pairDevice} from '../backend/pairing.mjs';import {signedEntitlements,publicKeys} from '../backend/entitlements.mjs';import {importJWK,jwtVerify} from 'jose';
test('automatic additive setup and stable signing use only existing Stripe webhook secret',async()=>{
 const DB=database();DB.raw.exec("CREATE TABLE orders(id TEXT PRIMARY KEY,sku TEXT,state TEXT);INSERT INTO orders VALUES('keep','theme_pack','active');");
 await Promise.all([ensureSchema(DB),ensureSchema(DB)]);assert.equal((await DB.prepare('SELECT * FROM orders').first()).id,'keep');
 const env={DB,SITE_ORIGIN:'https://veloratv.app',PAYMENTS_MODE:'live',STRIPE_ACCOUNT_ID:'acct_fixture',STRIPE_WEBHOOK_SECRET:'whsec_local_fixture_existing_only'};
 const a=await pairDevice(env,{installation_id:'AAAA-BBBB-CCCC-DDDD',package:'app.velora.tv'},'a'.repeat(64));assert.match(a.manual_code,/^\d{8}$/);
 await DB.prepare('UPDATE v5_devices SET account_id=? WHERE id=?').bind('device:'+a.device_id,a.device_id).run();
 await DB.prepare("INSERT INTO v5_grants VALUES('grant',?,'live','complimentary','plus',NULL,NULL,'proof',1)").bind(a.device_id).run();
 const dev=await DB.prepare('SELECT * FROM v5_devices WHERE id=?').bind(a.device_id).first(),proof=await signedEntitlements(env,dev),keys=await publicKeys(env);
 const verified=await jwtVerify(proof.token,await importJWK(keys.keys[0],'ES256'),{issuer:env.SITE_ORIGIN,audience:'app.velora.tv',algorithms:['ES256']});assert.equal(verified.payload.entitlements.plus,true);
 assert.deepEqual(await publicKeys(env),keys);assert.equal(keys.keys[0].d,undefined);
 const stored=await DB.prepare('SELECT * FROM v5_signing_keys').first();assert.ok(!stored.private_cipher.includes('"d"'));assert.ok(!stored.private_cipher.includes('PRIVATE'));
 await DB.prepare("UPDATE v5_grants SET revoked_at=1 WHERE id='grant'").run();const revoked=await signedEntitlements(env,dev);assert.equal((await jwtVerify(revoked.token,await importJWK(keys.keys[0],'ES256'),{issuer:env.SITE_ORIGIN,audience:'app.velora.tv'})).payload.entitlements.plus,false);
});
