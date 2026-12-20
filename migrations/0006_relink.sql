ALTER TABLE v5_checkout_attempts ADD COLUMN access_device_id TEXT REFERENCES v5_devices(id);
CREATE TABLE IF NOT EXISTS v5_relinks(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,old_device_id TEXT NOT NULL,new_device_id TEXT NOT NULL,expires_at INTEGER NOT NULL,approved_at INTEGER,approval_token TEXT,reason TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS v5_relink_source_pending ON v5_relinks(old_device_id) WHERE approved_at IS NULL;
