-- Fresh Cloudflare runtime support for manager devices, notifications and time blocks.
CREATE TABLE IF NOT EXISTS time_blocks (
  id TEXT PRIMARY KEY,
  local_date TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  created_by TEXT NOT NULL REFERENCES admin_users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (starts_at < ends_at)
);

CREATE INDEX IF NOT EXISTS idx_time_blocks_start ON time_blocks(starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_time_blocks_local_date ON time_blocks(local_date);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  token TEXT PRIMARY KEY,
  device TEXT NOT NULL DEFAULT 'web',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS salon_notification_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  email_enabled INTEGER NOT NULL DEFAULT 0 CHECK (email_enabled IN (0, 1)),
  firebase_project_id TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO salon_notification_settings (id, email_enabled, firebase_project_id)
VALUES (1, 0, '');
