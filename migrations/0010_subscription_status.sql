ALTER TABLE v5_checkout_attempts ADD COLUMN subscription_status TEXT;
ALTER TABLE v5_checkout_attempts ADD COLUMN cancel_at_period_end INTEGER NOT NULL DEFAULT 0;
ALTER TABLE v5_checkout_attempts ADD COLUMN paid_through INTEGER NOT NULL DEFAULT 0;
