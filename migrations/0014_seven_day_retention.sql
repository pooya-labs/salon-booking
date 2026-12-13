-- Seven-day retention access paths for automatic D1 cleanup.
-- The purge runs hourly; indexes keep the daily/hourly deletes bounded.
CREATE INDEX IF NOT EXISTS idx_bookings_ends_at
  ON bookings(ends_at);

CREATE INDEX IF NOT EXISTS idx_bookings_cancelled_updated
  ON bookings(updated_at)
  WHERE status = 'cancelled';

CREATE INDEX IF NOT EXISTS idx_time_blocks_ends_at
  ON time_blocks(ends_at);

CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created_at
  ON admin_audit_log(created_at);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_created_at
  ON admin_sessions(created_at);
