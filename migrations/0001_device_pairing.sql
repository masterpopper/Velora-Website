CREATE TABLE IF NOT EXISTS v5_devices (
 id TEXT PRIMARY KEY, installation_id TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL UNIQUE,
 account_id TEXT, created_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS v5_pairings (
 device_id TEXT PRIMARY KEY REFERENCES v5_devices(id), hash TEXT NOT NULL UNIQUE,
 manual_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, consumed_at INTEGER
);
