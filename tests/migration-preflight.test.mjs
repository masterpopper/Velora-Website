import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
const migrationDir=new URL('../migrations/',import.meta.url);
for(const shape of ['authenticated','guest'])test('additive v5 migration preserves '+shape+' legacy records',()=>{
 const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,${shape==='authenticated'?'account_id TEXT,':''}sku TEXT,state TEXT,mode TEXT);CREATE TABLE legacy_grants(id TEXT PRIMARY KEY,account_id TEXT,sku TEXT,revoked_at INTEGER);`);
 db.exec(`INSERT INTO orders VALUES('legacy',${shape==='authenticated'?"'owner',":''}'theme_pack','active','live');INSERT INTO legacy_grants VALUES('lifetime','owner','plus',NULL);`);
 const before=JSON.stringify(db.prepare('SELECT * FROM orders').all());const legacyBefore=JSON.stringify(db.prepare('SELECT * FROM legacy_grants').all());
 for(const file of readdirSync(migrationDir).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL(file,migrationDir),'utf8'));
 assert.equal(JSON.stringify(db.prepare('SELECT * FROM orders').all()),before);assert.equal(JSON.stringify(db.prepare('SELECT * FROM legacy_grants').all()),legacyBefore);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM v5_devices').get().n,0);
});
