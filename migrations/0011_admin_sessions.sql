CREATE TABLE IF NOT EXISTS v5_admin_sessions(hash TEXT PRIMARY KEY,password_version TEXT NOT NULL,expires_at INTEGER NOT NULL);
