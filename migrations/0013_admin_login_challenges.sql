-- Short-lived, one-time challenges for password-proof owner authentication.
CREATE TABLE IF NOT EXISTS admin_login_challenges (
  challenge_hash TEXT PRIMARY KEY,
  admin_user_id TEXT,
  username_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_admin_login_challenges_expiry
  ON admin_login_challenges(expires_at);
