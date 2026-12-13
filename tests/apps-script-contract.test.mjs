import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')
const api = read('worker/admin-api.ts')
const worker = read('worker/index.ts')
const security = read('worker/admin-security.ts')
const webClient = read('src/relay.ts')
const androidClient = read('android/app/src/main/java/com/pooyalabs/salonmanager/SalonApi.kt')
const pushWorker = read('public/firebase-messaging-sw.js')
const migration = read('migrations/0011_cloudflare_runtime.sql')
const categoryMigration = read('migrations/0012_service_categories.sql')
const pagesWorkflow = read('.github/workflows/deploy-pages.yml')
const androidWorkflow = read('.github/workflows/android-app.yml')

test('website and Android clients connect directly to Cloudflare without the Apps Script bridge', () => {
  assert.ok(webClient.includes('VITE_SALON_API_URL'))
  assert.ok(webClient.includes('x-salon-session-id'))
  assert.ok(androidClient.includes('BuildConfig.API_BASE_URL'))
  assert.ok(androidClient.includes('X-Salon-Session-Id'))
  assert.ok(!webClient.includes('google.script.com'))
  assert.ok(!webClient.includes('google.script.run'))
  assert.ok(!webClient.includes('iframe'))
  assert.ok(!androidClient.includes('google.script.com'))
  assert.ok(!androidClient.includes('proxy envelope'))
  assert.ok(!androidClient.includes('relayUrl'))
  assert.ok(pagesWorkflow.includes('VITE_SALON_API_URL: https://salon-booking.pooyagame141.workers.dev'))
  assert.ok(androidWorkflow.includes('SALON_API_URL: https://salon-booking.pooyagame141.workers.dev'))
})

test('Worker implements the public booking endpoints', () => {
  for (const route of [
    '/api/health', '/api/public/config', '/api/public/services',
    '/api/public/availability', '/api/public/bookings',
    '/api/public/bookings/lookup', '/api/public/bookings/cancel',
  ]) assert.ok(worker.includes(route), 'missing public API route ' + route)
  assert.ok(worker.includes('manageToken: managementToken'))
  assert.ok(worker.includes('input.firstName'))
  assert.ok(worker.includes('input.lastName'))
  assert.ok(worker.includes('reference: booking.reference'))
  assert.match(worker, /ok: true,\\s+reference,\\s+manageToken: managementToken/)
  assert.ok(read('src/App.tsx').includes("'Idempotency-Key': attemptKey"))
  assert.ok(read('src/App.tsx').includes("new Uint8Array(32)"))
})

test('Worker implements all native manager and dashboard endpoints', () => {
  for (const route of [
    '/api/admin/setup-status', '/api/admin/bootstrap', '/api/admin/login',
    '/api/admin/logout', '/api/admin/me', '/api/admin/bookings',
    '/api/admin/day-schedule', '/api/admin/time-blocks',
    '/api/admin/push-subscriptions', '/api/admin/notifications',
    '/api/admin/notifications/test', '/api/admin/services',
    '/api/admin/schedule', '/api/admin/settings',
    '/api/admin/schedule', '/api/admin/settings', '/api/admin/schedule/exceptions',
  ]) {
    if (route === '/api/admin/schedule/exceptions' || route === '/api/admin/settings' || route === '/api/admin/schedule') {
      assert.ok(api.includes(route), 'missing manager API route ' + route)
    } else {
      assert.ok(api.includes(route), 'missing manager API route ' + route)
    }
  }
  assert.ok(api.includes('const weekdayMatch'))
  assert.ok(api.includes(String.raw`schedule\/weekly\/`))
})

test('Web and native Android sessions use hashed opaque tokens', () => {
  assert.ok(security.includes('getNativeSessionId'))
  assert.ok(security.includes('hashNativeSessionId'))
  assert.ok(api.includes('hashNativeSessionId'))
  assert.ok(api.includes('getNativeSessionId'))
  assert.ok(worker.includes('TRUSTED_BROWSER_ORIGINS'))
  assert.ok(worker.includes('access-control-allow-headers'))
})

test('manager device subscriptions and FCM use data-only high-priority messages', () => {
  assert.ok(api.includes('push_subscriptions'))
  assert.ok(api.includes('FCM_SERVICE_ACCOUNT_JSON'))
  assert.ok(api.includes('firebase.messaging'))
  assert.ok(api.includes("priority: 'HIGH'"))
  assert.ok(api.includes('sendOwnerPush'))
  assert.ok(pushWorker.includes('messaging.onBackgroundMessage'))
  assert.ok(pushWorker.includes('self.skipWaiting()'))
  assert.ok(pushWorker.includes('self.clients.claim()'))
})

test('fresh Cloudflare database creates time blocks and notification settings without legacy data', () => {
  assert.ok(migration.includes('CREATE TABLE IF NOT EXISTS time_blocks'))
  assert.ok(migration.includes('CREATE TABLE IF NOT EXISTS push_subscriptions'))
  assert.ok(migration.includes('CREATE TABLE IF NOT EXISTS salon_notification_settings'))
  assert.ok(migration.includes('INSERT OR IGNORE'))
  assert.ok(categoryMigration.includes('ALTER TABLE services ADD COLUMN category'))
  assert.ok(api.includes('category: service.category'))
  assert.ok(worker.includes('category: service.category'))
})
