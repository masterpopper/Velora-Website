CREATE TABLE IF NOT EXISTS v5_device_hints (
 hint_hash TEXT PRIMARY KEY, device_id TEXT NOT NULL UNIQUE REFERENCES v5_devices(id)
);
CREATE TABLE IF NOT EXISTS v5_device_recoveries (
 id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES v5_devices(id),
 requester_hash TEXT NOT NULL UNIQUE, previous_hash TEXT NOT NULL,
 code_hash TEXT NOT NULL UNIQUE, manual_hash TEXT NOT NULL UNIQUE,
 expires_at INTEGER NOT NULL, approved_at INTEGER, approval_token TEXT
);
