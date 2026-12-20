CREATE TABLE IF NOT EXISTS v5_phone_sessions(hash TEXT PRIMARY KEY,device_id TEXT NOT NULL REFERENCES v5_devices(id),expires_at INTEGER NOT NULL);
