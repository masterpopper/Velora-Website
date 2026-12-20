CREATE TABLE IF NOT EXISTS v5_invoice_payments(payment_intent TEXT PRIMARY KEY,attempt_id TEXT NOT NULL REFERENCES v5_checkout_attempts(id),invoice_id TEXT NOT NULL,mode TEXT NOT NULL);
