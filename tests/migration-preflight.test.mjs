import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
const migrationDir=new URL('../migrations/',import.meta.url);
for(const shape of ['authenticated','guest'])test('additive v5 migration preserves '+shape+' legacy records',()=>{
 const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,${shape==='authenticated'?'account_id TEXT,':''}sku TEXT,state TEXT,mode TEXT);CREATE TABLE legacy_grants(id TEXT PRIMARY KEY,account_id TEXT,sku TEXT,revoked_at INTEGER);`);
 db.exec(`INSERT INTO orders VALUES('legacy',${shape==='authenticated'?"'owner',":''}'theme_pack','active','live');INSERT INTO legacy_grants VALUES('lifetime','owner','plus',NULL);`);
 const before=JSON.stringify(db.prepare('SELECT * FROM orders').all());const legacyBefore=JSON.stringify(db.prepare('SELECT * FROM legacy_grants').all());
 for(const file of ["0000_auth.sql", "0001_device_pairing.sql", "0002_grants.sql", "0003_pair_cancel.sql", "0004_checkout.sql", "0005_webhooks.sql", "0006_relink.sql", "0007_phone_sessions.sql", "0008_invoice_payments.sql", "0009_signing_keys.sql", "0010_subscription_status.sql", "0011_admin_sessions.sql", "0012_registration_recovery.sql"])db.exec(readFileSync(new URL(file,migrationDir),'utf8'));
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM orders').all()),before);assert.equal(JSON.stringify(db.prepare('SELECT * FROM legacy_grants').all()),legacyBefore);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM v5_devices').get().n,0);
});
