const RETENTION_DAYS = 7;

export interface SalonRetentionResult {
  deletedBookings: number;
  deletedTimeBlocks: number;
  deletedAuditEntries: number;
  deletedSessions: number;
  deletedChallenges: number;
  deletedAdminRateLimits: number;
  deletedPublicRateLimits: number;
}

/**
 * Purges operational history from the live D1 database.
 *
 * Active/future bookings are never removed. Completed or otherwise past
 * bookings expire seven days after their scheduled end; cancelled bookings
 * expire seven days after cancellation even when their original appointment
 * date was in the future. Child status/idempotency rows cascade with bookings.
 */
export async function purgeExpiredSalonData(
  db: D1Database,
  now = new Date(),
): Promise<SalonRetentionResult> {
  const cutoffDate = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const cutoffIso = cutoffDate.toISOString();
  const nowIso = now.toISOString();
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const consumedChallengeCutoff = nowSeconds - 5 * 60;

  const results = await db.batch([
    db.prepare(
      `DELETE FROM bookings
       WHERE ends_at <= ?
          OR (status = 'cancelled' AND julianday(updated_at) <= julianday(?))`,
    ).bind(cutoffIso, cutoffIso),
    db.prepare(
      'DELETE FROM time_blocks WHERE ends_at <= ?',
    ).bind(cutoffIso),
    db.prepare(
      'DELETE FROM admin_audit_log WHERE julianday(created_at) <= julianday(?)',
    ).bind(cutoffIso),
    db.prepare(
      'DELETE FROM admin_sessions WHERE expires_at <= ? OR julianday(created_at) <= julianday(?)',
    ).bind(nowIso, cutoffIso),
    db.prepare(
      'DELETE FROM admin_login_challenges WHERE expires_at <= ? OR (consumed_at IS NOT NULL AND consumed_at <= ?)',
    ).bind(nowSeconds, consumedChallengeCutoff),
    db.prepare(
      'DELETE FROM admin_rate_limits WHERE expires_at <= ?',
    ).bind(nowSeconds),
    db.prepare(
      'DELETE FROM public_rate_limits WHERE expires_at <= ?',
    ).bind(nowSeconds),
  ]);

  const changes = results.map((result) => Number(result.meta?.changes ?? 0));
  return {
    deletedBookings: changes[0] ?? 0,
    deletedTimeBlocks: changes[1] ?? 0,
    deletedAuditEntries: changes[2] ?? 0,
    deletedSessions: changes[3] ?? 0,
    deletedChallenges: changes[4] ?? 0,
    deletedAdminRateLimits: changes[5] ?? 0,
    deletedPublicRateLimits: changes[6] ?? 0,
  };
}
