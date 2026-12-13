import assert from 'node:assert/strict'
import test from 'node:test'
import { purgeExpiredSalonData } from '../worker/retention.ts'

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000

const createDatabase = () => {
  const calls = []
  return {
    calls,
    prepare(sql) {
      return {
        sql,
        bind(...values) {
          return { sql, values }
        },
      }
    },
    async batch(statements) {
      calls.push(statements)
      return statements.map((_, index) => ({ meta: { changes: index + 1 } }))
    },
  }
}

test('salon retention uses an exact seven-day UTC cutoff', async () => {
  const db = createDatabase()
  const now = new Date('2026-12-13T08:30:00.000Z')

  const result = await purgeExpiredSalonData(db, now)

  assert.equal(db.calls.length, 1)
  const statements = db.calls[0]
  assert.equal(statements.length, 7)

  const cutoff = new Date(now.getTime() - RETENTION_MS).toISOString()
  assert.equal(statements[0].values[0], cutoff)
  assert.equal(statements[0].values[1], cutoff)
  assert.equal(statements[1].values[0], cutoff)
  assert.equal(statements[2].values[0], cutoff)
  assert.equal(statements[3].values[0], now.toISOString())
  assert.equal(statements[3].values[1], cutoff)

  assert.equal(result.deletedBookings, 1)
  assert.equal(result.deletedTimeBlocks, 2)
  assert.equal(result.deletedAuditEntries, 3)
  assert.equal(result.deletedSessions, 4)
  assert.equal(result.deletedChallenges, 5)
  assert.equal(result.deletedAdminRateLimits, 6)
  assert.equal(result.deletedPublicRateLimits, 7)
})

test('salon retention preserves future bookings and expires cancelled appointments by cancellation time', async () => {
  const db = createDatabase()
  await purgeExpiredSalonData(db, new Date('2026-12-13T08:30:00.000Z'))

  const bookingDelete = db.calls[0][0].sql
  assert.match(bookingDelete, /ends_at <= \?/)
  assert.match(bookingDelete, /status = 'cancelled'/)
  assert.match(bookingDelete, /updated_at/)
  assert.doesNotMatch(bookingDelete, /created_at <=/)
  assert.doesNotMatch(bookingDelete, /DELETE FROM bookings\s*$/)
})

test('booking child history is removed by foreign-key cascade, not copied into a second customer profile', async () => {
  const db = createDatabase()
  await purgeExpiredSalonData(db, new Date('2026-12-13T08:30:00.000Z'))

  const sql = db.calls[0].map((statement) => statement.sql).join('\n')
  assert.match(sql, /DELETE FROM bookings/)
  assert.doesNotMatch(sql, /DELETE FROM booking_status_events/)
  assert.doesNotMatch(sql, /DELETE FROM booking_idempotency/)
})
