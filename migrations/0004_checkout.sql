CREATE TABLE IF NOT EXISTS v5_checkout_attempts (
 id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES v5_devices(id), account_id TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('live','test')), stripe_account TEXT NOT NULL,
 price_id TEXT NOT NULL, product_id TEXT NOT NULL, session_id TEXT UNIQUE, subscription_id TEXT UNIQUE,
 checkout_url TEXT, state TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS v5_one_pending_checkout ON v5_checkout_attempts(device_id,mode) WHERE state='pending';
