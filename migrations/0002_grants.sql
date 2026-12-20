CREATE TABLE IF NOT EXISTS v5_grants (
 id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES v5_devices(id), mode TEXT NOT NULL CHECK(mode IN ('live','test')),
 kind TEXT NOT NULL CHECK(kind IN ('monthly','lifetime','complimentary')), sku TEXT NOT NULL CHECK(sku IN ('plus','theme_pack')),
 expires_at INTEGER, revoked_at INTEGER, source_ref TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS v5_audit (
 id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, device_id TEXT NOT NULL,
 reason TEXT NOT NULL, created_at INTEGER NOT NULL
);
