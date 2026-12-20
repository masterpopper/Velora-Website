ALTER TABLE v5_checkout_attempts ADD COLUMN lock_token TEXT;
ALTER TABLE v5_checkout_attempts ADD COLUMN lock_until INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS v5_webhook_events(id TEXT PRIMARY KEY,attempt_id TEXT NOT NULL,type TEXT NOT NULL,processed_at INTEGER NOT NULL);
