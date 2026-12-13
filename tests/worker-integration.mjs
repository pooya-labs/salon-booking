import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = process.cwd()
const runId = `${process.pid}-${Date.now()}`
const tempDirectory = await mkdtemp(join(tmpdir(), 'salon-booking-worker-'))
const configPath = join(root, `.wrangler.integration-${runId}.toml`)
const persistPath = join(tempDirectory, '.wrangler', 'state')
const sessionSecret = 'local-worker-integration-secret-'.padEnd(64, 'x')
const baseHeaders = { 'cf-connecting-ip': '203.0.113.42' }
const adminPassword = '48273915'
const adminPasswordHash = (() => {
  const salt = randomBytes(16)
  const saltedPassword = pbkdf2Sync(adminPassword, salt, 600_000, 32, 'sha256')
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest()
  const storedKey = createHash('sha256').update(clientKey).digest()
  return 'pbkdf2-scram-sha256$600000$' + salt.toString('hex') + '$' + storedKey.toString('hex')
})()

const createLegacyAdminPasswordHash = (password) => {
  const salt = randomBytes(16)
  const derivedKey = pbkdf2Sync(password, salt, 600_000, 32, 'sha256')
  return 'pbkdf2-sha256$600000$' + salt.toString('hex') + '$' + derivedKey.toString('hex')
}

const createAdminProof = (password, username, challenge) => {
  const salt = Buffer.from(challenge.salt, 'hex')
  const saltedPassword = pbkdf2Sync(password, salt, challenge.iterations, 32, 'sha256')
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest()
  const storedKey = createHash('sha256').update(clientKey).digest()
  const signature = createHmac('sha256', storedKey)
    .update(`salon-admin-login-v1:${username}:${challenge.challenge}`)
    .digest()
  return Buffer.from(clientKey.map((value, index) => value ^ signature[index])).toString('hex')
}
let workerProcess
let workerLogs = ''

const appendLogs = (chunk) => {
  workerLogs = (workerLogs + chunk.toString()).slice(-12_000)
}

const terminateProcessTree = (child, signal) => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform !== 'win32' && child.pid) {
    try {
      process.kill(-child.pid, signal)
      return
    } catch {
      // Fall back to the direct child when the process group is already gone.
    }
  }
  child.kill(signal)
}

const runWrangler = (args, timeoutMs = 120_000) => new Promise((resolvePromise, rejectPromise) => {
  const executable = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const child = spawn(executable, ['wrangler', ...args], {
    cwd: root,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: 'true' },
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  const timer = setTimeout(() => {
    terminateProcessTree(child, 'SIGTERM')
    rejectPromise(new Error(`Wrangler command timed out: ${args.join(' ')}\n${stderr}`))
  }, timeoutMs)
  child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
  child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
  child.once('error', (error) => {
    clearTimeout(timer)
    rejectPromise(error)
  })
  child.once('close', (code) => {
    clearTimeout(timer)
    if (code === 0) resolvePromise({ stdout, stderr })
    else rejectPromise(new Error(
      `Wrangler command failed (${code}): ${args.join(' ')}\n${stdout}\n${stderr}`,
    ))
  })
})

const getFreePort = async () => {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not allocate a local test port')
  await new Promise((resolvePromise, rejectPromise) => server.close((error) => error ? rejectPromise(error) : resolvePromise()))
  return address.port
}

const addDateKeyDaysForTest = (value, amount) => {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + amount))
  return [
    String(date.getUTCFullYear()).padStart(4, '0'),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

const expectJson = async (response, expectedStatus, label) => {
  const body = await response.json()
  assert.equal(
    response.status,
    expectedStatus,
    `${label}: expected HTTP ${expectedStatus}, received ${response.status}: ${JSON.stringify(body)}`,
  )
  return body
}

const request = (baseUrl, path, options = {}) => {
  const headers = new Headers({ ...baseHeaders, ...(options.headers ?? {}) })
  if (options.body !== undefined) headers.set('content-type', 'application/json')
  return fetch(new URL(path, baseUrl), {
    ...options,
    headers,
    signal: options.signal ?? AbortSignal.timeout(15_000),
  })
}

const loginWithChallenge = async (baseUrl, username, password, headers = {}) => {
  const challenge = await expectJson(await request(baseUrl, '/api/admin/login-challenge', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username }),
  }), 200, 'admin login challenge')
  assert.match(challenge.challenge, /^[0-9a-f]{64}$/i)
  assert.match(challenge.salt, /^[0-9a-f]{32}$/i)
  assert.equal(challenge.iterations, 600_000)
  const proof = createAdminProof(password, username, challenge)
  return request(baseUrl, '/api/admin/login', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username, challenge: challenge.challenge, proof }),
  })
}

const waitForWorker = async (baseUrl) => {
  const deadline = Date.now() + 90_000
  let lastError = ''
  while (Date.now() < deadline) {
    if (workerProcess.exitCode !== null || workerProcess.signalCode !== null) {
      throw new Error(`Wrangler exited before becoming ready.\n${workerLogs}`)
    }
    try {
      const response = await fetch(new URL('/api/health', baseUrl), { signal: AbortSignal.timeout(1500) })
      if (response.ok) return
      lastError = `health endpoint returned ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 400))
  }
  throw new Error(`Worker did not become ready: ${lastError}\n${workerLogs}`)
}

try {
  const originalConfig = await readFile(join(root, 'wrangler.toml'), 'utf8')
  const testConfig = originalConfig.replace(
    /database_id\s*=\s*"[^"]+"/,
    'database_id = "00000000-0000-4000-8000-000000000001"',
  )
  assert.notEqual(testConfig, originalConfig, 'wrangler.toml must contain a D1 database_id')
  await writeFile(configPath, testConfig, 'utf8')

  console.log('Applying all D1 migrations to an isolated local database...')
  await runWrangler([
    'd1', 'migrations', 'apply', 'salon-booking',
    '--local', '--persist-to', persistPath, '--config', configPath,
  ])

  const bookingDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000)
  const date = [
    String(bookingDate.getUTCFullYear()).padStart(4, '0'),
    String(bookingDate.getUTCMonth() + 1).padStart(2, '0'),
    String(bookingDate.getUTCDate()).padStart(2, '0'),
  ].join('-')
  const weekday = bookingDate.getUTCDay()
  const seedSql = [
    `INSERT INTO services (id, name, description, duration_minutes, price_amount, price_currency, is_active, sort_order) VALUES ('11111111-1111-4111-8111-111111111111', 'Integration service', '', 30, 10000, 'IRR', 1, 0)`,
    `UPDATE salon_settings SET setting_value = 'UTC' WHERE setting_key = 'local_timezone'`,
    `UPDATE salon_settings SET setting_value = '0' WHERE setting_key = 'min_booking_notice_minutes'`,
    `UPDATE salon_settings SET setting_value = '30' WHERE setting_key = 'booking_window_days'`,
    `UPDATE salon_settings SET setting_value = '30' WHERE setting_key = 'slot_interval_minutes'`,
    `UPDATE salon_settings SET setting_value = '0' WHERE setting_key = 'buffer_minutes'`,
    `INSERT INTO opening_hours (id, weekday, opens_at, closes_at, is_closed) VALUES ('integration-hours', ${weekday}, '09:00', '17:00', 0)`,
  ].join(';\n')
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command', seedSql,
  ])

  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const bootstrapToken = 'local-worker-bootstrap-only-token-2026'
  const executable = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  workerProcess = spawn(executable, [
    'wrangler', 'dev', '--config', configPath, '--ip', '127.0.0.1',
    '--port', String(port), '--persist-to', persistPath,
    '--var', `SESSION_SECRET:${sessionSecret}`,
    '--var', `ADMIN_BOOTSTRAP_TOKEN:${bootstrapToken}`,
  ], {
    cwd: root,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: 'true' },
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  workerProcess.stdout.on('data', appendLogs)
  workerProcess.stderr.on('data', appendLogs)

  await waitForWorker(baseUrl)
  console.log('Worker is running. Exercising public booking and customer-management routes...')

  const healthResponse = await request(baseUrl, '/api/health')
  const health = await expectJson(healthResponse, 200, 'health')
  assert.equal(health.service, 'salon-booking-api')
  assert.equal(healthResponse.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(healthResponse.headers.get('x-frame-options'), 'DENY')
  assert.equal(healthResponse.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()')
  assert.equal(healthResponse.headers.get('cross-origin-resource-policy'), 'same-origin')
  assert.equal(healthResponse.headers.get('content-security-policy'), "default-src 'none'; base-uri 'none'; frame-ancestors 'none'")

  const publicPage = await request(baseUrl, '/')
  assert.equal(publicPage.status, 200, 'Worker should serve its static entry page')
  const publicPolicy = publicPage.headers.get('content-security-policy') ?? ''
  assert.match(publicPolicy, /script-src 'self'/)
  assert.match(publicPolicy, /style-src 'self' 'unsafe-inline'/)
  assert.match(publicPolicy, /img-src 'self' data:/)
  assert.match(publicPolicy, /font-src 'self' data:/)
  assert.match(publicPolicy, /connect-src 'self'/)
  assert.match(publicPolicy, /object-src 'none'/)
  assert.match(publicPolicy, /base-uri 'self'/)
  assert.match(publicPolicy, /form-action 'self'/)
  assert.match(publicPolicy, /frame-ancestors 'none'/)
  assert.doesNotMatch(publicPolicy, /https:/, 'HTML CSP must not allow arbitrary external HTTPS resources')
  assert.doesNotMatch(publicPolicy, /unsafe-eval/, 'HTML CSP must not allow eval-like script execution')
  assert.equal(publicPage.headers.get('x-frame-options'), 'DENY')

  const adminPage = await request(baseUrl, '/admin')
  assert.equal(adminPage.status, 200, 'admin route should serve the protected entry shell')
  assert.match(adminPage.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
  assert.equal(adminPage.headers.get('x-frame-options'), 'DENY')

  const config = await expectJson(await request(baseUrl, '/api/public/config'), 200, 'public config')
  assert.equal(config.configured, true)
  assert.equal(config.timezone, 'UTC')

  const services = await expectJson(await request(baseUrl, '/api/public/services'), 200, 'public services')
  assert.equal(services.services.length, 1)
  assert.equal(services.services[0].id, '11111111-1111-4111-8111-111111111111')

  const availabilityPath = `/api/public/availability?date=${date}&serviceId=11111111-1111-4111-8111-111111111111`
  const availability = await expectJson(await request(baseUrl, availabilityPath), 200, 'availability')
  assert.ok(availability.slots.includes('09:00'), 'first valid local opening slot should be returned')

  const bookingInput = {
    serviceId: '11111111-1111-4111-8111-111111111111',
    date,
    time: '09:00',
    name: 'Integration Client',
    phone: '+491234567890',
    note: 'Automated integration fixture',
  }
  const idempotencyKey = 'a'.repeat(64)
  const bookingRequestOptions = {
    method: 'POST',
    headers: { 'idempotency-key': idempotencyKey },
    body: JSON.stringify(bookingInput),
  }
  const created = await expectJson(await request(
    baseUrl, '/api/public/bookings', bookingRequestOptions,
  ), 201, 'create booking')

  const booking = created.booking
  assert.match(booking.reference, /^SB-[A-HJ-NP-Z2-9]{7}$/)
  assert.match(booking.managementToken, /^[0-9a-f]{64}$/i, 'management token must contain 256 bits')
  assert.equal(booking.status, 'pending')

  // Simulate a lost HTTP response: the same key and same normalized request
  // must return the original reference and management token, not make a new row.
  const replay = await expectJson(await request(
    baseUrl, '/api/public/bookings', bookingRequestOptions,
  ), 200, 'replay idempotent booking')
  assert.equal(replay.replayed, true)
  assert.equal(replay.booking.reference, booking.reference)
  assert.equal(replay.booking.managementToken, booking.managementToken)

  const reusedKey = await expectJson(await request(baseUrl, '/api/public/bookings', {
    method: 'POST',
    headers: { 'idempotency-key': idempotencyKey },
    body: JSON.stringify({ ...bookingInput, note: 'Different customer intent' }),
  }), 409, 'reject idempotency key with changed payload')
  assert.equal(reusedKey.error, 'idempotency_key_reused')

  const missingIdempotencyKey = await expectJson(await request(baseUrl, '/api/public/bookings', {
    method: 'POST',
    body: JSON.stringify(bookingInput),
  }), 400, 'require booking idempotency key')
  assert.equal(missingIdempotencyKey.error, 'idempotency_key_required')

  const conflict = await expectJson(await request(baseUrl, '/api/public/bookings', {
    method: 'POST',
    headers: { 'idempotency-key': 'b'.repeat(64) },
    body: JSON.stringify(bookingInput),
  }), 409, 'different idempotency key cannot double-book a slot')
  assert.equal(conflict.error, 'slot_unavailable')

  // Two simultaneous deliveries of the same logical attempt must still
  // create one booking and return the same one-time management credential.
  const concurrentKey = 'c'.repeat(64)
  const concurrentOptions = {
    method: 'POST',
    headers: { 'idempotency-key': concurrentKey },
    body: JSON.stringify({ ...bookingInput, time: '09:30' }),
  }
  const concurrentResponses = await Promise.all([
    request(baseUrl, '/api/public/bookings', concurrentOptions),
    request(baseUrl, '/api/public/bookings', concurrentOptions),
  ])
  assert.deepEqual(
    concurrentResponses.map((response) => response.status).sort((left, right) => left - right),
    [200, 201],
    'concurrent same-key requests should produce one creation and one replay',
  )
  const concurrentBodies = await Promise.all(concurrentResponses.map((response) => response.json()))
  assert.equal(concurrentBodies[0].booking.reference, concurrentBodies[1].booking.reference)
  assert.equal(concurrentBodies[0].booking.managementToken, concurrentBodies[1].booking.managementToken)
  assert.equal(concurrentBodies.filter((body) => body.replayed === true).length, 1)

  const origin = new URL(baseUrl).origin
  const managementHeaders = { origin }

  console.log('Checking owner bootstrap, sessions, service management and booking authorization...')
  const setup = await expectJson(await request(baseUrl, '/api/admin/setup-status'), 200, 'admin setup status')
  assert.equal(setup.initialized, false)
  assert.equal(setup.bootstrapAvailable, true)

  const blockedBootstrap = await expectJson(await request(baseUrl, '/api/admin/bootstrap', {
    method: 'POST',
    headers: { origin: 'https://attacker.invalid', 'x-admin-bootstrap-token': bootstrapToken },
    body: JSON.stringify({ username: 'integration-owner', passwordHash: adminPasswordHash }),
  }), 403, 'cross-origin admin bootstrap')
  assert.equal(blockedBootstrap.error, 'forbidden_origin')

  const rejectedBootstrap = await expectJson(await request(baseUrl, '/api/admin/bootstrap', {
    method: 'POST',
    headers: { origin, 'x-admin-bootstrap-token': 'wrong-bootstrap-token' },
    body: JSON.stringify({ username: 'integration-owner', passwordHash: adminPasswordHash }),
  }), 401, 'invalid admin bootstrap token')
  assert.equal(rejectedBootstrap.error, 'invalid_bootstrap_token')

  const bootstrapResponse = await request(baseUrl, '/api/admin/bootstrap', {
    method: 'POST',
    headers: { origin, 'x-admin-bootstrap-token': bootstrapToken },
    body: JSON.stringify({ username: 'integration-owner', passwordHash: adminPasswordHash }),
  })
  const bootstrapped = await expectJson(bootstrapResponse, 200, 'first owner bootstrap')
  assert.equal(bootstrapped.user.username, 'integration-owner')
  const bootstrapSetCookie = bootstrapResponse.headers.get('set-cookie') ?? ''
  assert.match(bootstrapSetCookie, /__Host-salon_session=[0-9a-f]{64}/i)
  assert.match(bootstrapSetCookie, /HttpOnly/i)
  assert.match(bootstrapSetCookie, /Secure/i)
  assert.match(bootstrapSetCookie, /SameSite=Strict/i)
  const firstSessionCookie = bootstrapSetCookie.split(';', 1)[0]
  const ownerHeaders = { origin, cookie: firstSessionCookie }

  const initialized = await expectJson(await request(baseUrl, '/api/admin/setup-status'), 200, 'initialized admin status')
  assert.equal(initialized.initialized, true)
  assert.equal(initialized.bootstrapAvailable, false)

  const anonymousAdmin = await expectJson(await request(baseUrl, '/api/admin/services'), 401, 'anonymous admin services')
  assert.equal(anonymousAdmin.error, 'unauthorized')

  const legacyPasswordHash = createLegacyAdminPasswordHash(adminPassword)
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    `UPDATE admin_users SET password_hash = '${legacyPasswordHash}' WHERE username = 'integration-owner'`,
  ])

  const singleUseChallenge = await expectJson(await request(baseUrl, '/api/admin/login-challenge', {
    method: 'POST',
    headers: { origin },
    body: JSON.stringify({ username: 'integration-owner' }),
  }), 200, 'single-use login challenge')
  const legacyUpgradeCheck = await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    "SELECT CASE WHEN password_hash LIKE 'pbkdf2-scram-sha256$%' THEN 'SCRAM_UPGRADED' ELSE 'NOT_UPGRADED' END AS result FROM admin_users WHERE username = 'integration-owner'",
  ])
  assert.match(legacyUpgradeCheck.stdout, /SCRAM_UPGRADED/)
  const singleUseProof = createAdminProof(adminPassword, 'integration-owner', singleUseChallenge)
  const singleUseBody = JSON.stringify({
    username: 'integration-owner',
    challenge: singleUseChallenge.challenge,
    proof: singleUseProof,
  })
  const singleUseLogin = await expectJson(await request(baseUrl, '/api/admin/login', {
    method: 'POST',
    headers: { origin },
    body: singleUseBody,
  }), 200, 'valid one-time login proof')
  assert.equal(singleUseLogin.user.username, 'integration-owner')
  const replayedLogin = await expectJson(await request(baseUrl, '/api/admin/login', {
    method: 'POST',
    headers: { origin },
    body: singleUseBody,
  }), 401, 'replayed login proof')
  assert.equal(replayedLogin.error, 'invalid_credentials')

  const expiredSessionHash = 'expired-session-integration-hash'
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    `INSERT INTO admin_sessions (id_hash, admin_user_id, expires_at) VALUES ('${expiredSessionHash}', '${bootstrapped.user.id}', '2000-01-01T00:00:00.000Z')`,
  ])

  const anonymousAfterExpirySeed = await expectJson(await request(baseUrl, '/api/admin/services'), 401, 'anonymous request does not prune expired owner sessions')
  assert.equal(anonymousAfterExpirySeed.error, 'unauthorized')

  const expiredSessionAfterProbe = await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    `SELECT CASE WHEN EXISTS (SELECT 1 FROM admin_sessions WHERE id_hash = '${expiredSessionHash}') THEN 'EXPIRED_SESSION_REMAINS' ELSE 'EXPIRED_SESSION_CLEARED' END AS result`,
  ])
  assert.match(expiredSessionAfterProbe.stdout, /EXPIRED_SESSION_REMAINS/,
    'unauthenticated admin probes must not write to the sessions table')

  const renewedLoginResponse = await loginWithChallenge(baseUrl, 'integration-owner', adminPassword, { origin })
  const renewedLogin = await expectJson(renewedLoginResponse, 200, 'successful login prunes expired sessions')
  assert.equal(renewedLogin.user.username, 'integration-owner')
  const renewedCookie = renewedLoginResponse.headers.get('set-cookie') ?? ''
  const expiredSessionAfterLogin = await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    `SELECT CASE WHEN EXISTS (SELECT 1 FROM admin_sessions WHERE id_hash = '${expiredSessionHash}') THEN 'EXPIRED_SESSION_REMAINS' ELSE 'EXPIRED_SESSION_CLEARED' END AS result`,
  ])
  assert.match(expiredSessionAfterLogin.stdout, /EXPIRED_SESSION_CLEARED/,
    'successful session issuance should prune expired sessions')

  const ownerMe = await expectJson(await request(baseUrl, '/api/admin/me', {
    headers: { origin, cookie: renewedCookie.split(';', 1)[0] },
  }), 200, 'renewed owner session')
  assert.equal(ownerMe.user.username, 'integration-owner')

  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    "INSERT INTO admin_rate_limits (bucket_hash, window_started_at, attempts, expires_at) VALUES ('expired-admin-limit-integration', 1, 1, 1)",
  ])
  const expiredLimitLogin = await expectJson(await request(baseUrl, '/api/admin/login', {
    method: 'POST',
    headers: { origin },
    body: JSON.stringify({ username: 'missing-owner', password: 'Not-a-real-password-2026' }),
  }), 401, 'invalid admin login')
  assert.equal(expiredLimitLogin.error, 'invalid_credentials')
  const expiredRateLimitCheck = await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    "SELECT CASE WHEN EXISTS (SELECT 1 FROM admin_rate_limits WHERE bucket_hash = 'expired-admin-limit-integration') THEN 'EXPIRED_ADMIN_LIMIT_REMAINS' ELSE 'EXPIRED_ADMIN_LIMIT_CLEARED' END AS result",
  ])
  assert.match(expiredRateLimitCheck.stdout, /EXPIRED_ADMIN_LIMIT_CLEARED/)

  // Exercise high-volume owner visibility and schedule-safety guards beyond the old
  // 200-row cap. All but the final booking fit inside the proposed interval.
  const overflowDate = addDateKeyDaysForTest(date, 2)
  const overflowSeedSql = `
    WITH RECURSIVE seq(x) AS (
      VALUES (0)
      UNION ALL
      SELECT x + 1 FROM seq WHERE x < 200
    )
    INSERT INTO bookings (
      id, reference_code, service_id, client_name, client_phone,
      starts_at, ends_at, status, client_note
    )
    SELECT
      'overflow-' || x,
      'SB-' || printf('%07d', x + 1000000),
      '11111111-1111-4111-8111-111111111111',
      'Synthetic overflow QA',
      '+491234567899',
      strftime('%Y-%m-%dT%H:%M:%SZ', '${overflowDate} 09:00:00', '+' || x || ' minutes'),
      strftime('%Y-%m-%dT%H:%M:%SZ', '${overflowDate} 09:00:00', '+' || (x + 1) || ' minutes'),
      'pending',
      ''
    FROM seq;
    INSERT INTO bookings (
      id, reference_code, service_id, client_name, client_phone,
      starts_at, ends_at, status, client_note
    ) VALUES (
      'overflow-late', 'SB-9999999', '11111111-1111-4111-8111-111111111111',
      'Synthetic overflow QA', '+491234567899',
      '${overflowDate}T18:00:00.000Z', '${overflowDate}T18:01:00.000Z',
      'pending', ''
    );
  `
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command', overflowSeedSql,
  ])

  const rangeEndDate = new Date(bookingDate)
  rangeEndDate.setUTCDate(rangeEndDate.getUTCDate() + 6)
  const rangeEnd = [
    String(rangeEndDate.getUTCFullYear()).padStart(4, '0'),
    String(rangeEndDate.getUTCMonth() + 1).padStart(2, '0'),
    String(rangeEndDate.getUTCDate()).padStart(2, '0'),
  ].join('-')
  const ownerBookings = await expectJson(await request(
    baseUrl,
    `/api/admin/bookings?from=${date}&to=${rangeEnd}`,
    { headers: ownerHeaders },
  ), 200, 'owner booking list')
  assert.equal(ownerBookings.from, date, 'owner booking list should preserve the selected range start')
  assert.equal(ownerBookings.to, rangeEnd, 'owner booking list should preserve the selected range end')
  assert.equal(ownerBookings.bookings.filter((item) => item.id.startsWith('overflow-')).length, 202,
    'owner booking list must return every booking beyond the previous 200-row cap')

  const invalidOwnerRange = await expectJson(await request(
    baseUrl,
    `/api/admin/bookings?from=${date}&to=${addDateKeyDaysForTest(date, 32)}`,
    { headers: ownerHeaders },
  ), 400, 'owner booking range exceeds server limit')
  assert.equal(invalidOwnerRange.error, 'invalid_date_range')
  const ownerBooking = ownerBookings.bookings.find((item) => item.reference === booking.reference)
  assert.ok(ownerBooking, 'authenticated owner should see the new booking')
  assert.equal(ownerBooking.name, 'Integration Client')
  assert.equal(ownerBooking.phone, '+491234567890')
  assert.equal(ownerBooking.status, 'pending')

  const confirmResponse = await request(
    baseUrl,
    `/api/admin/bookings/${ownerBooking.id}/status`,
    {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ status: 'confirmed' }),
    },
  )
  const confirmed = await confirmResponse.json()
  if (confirmResponse.status !== 200) {
    const stateAfterConfirm = await expectJson(await request(
      baseUrl,
      `/api/admin/bookings?from=${date}&to=${date}`,
      { headers: ownerHeaders },
    ), 200, 'diagnostic owner booking list')
    const observed = stateAfterConfirm.bookings.find((item) => item.id === ownerBooking.id)
    console.error('Owner status diagnostic:', {
      responseStatus: confirmResponse.status,
      response: confirmed,
      observedDatabaseStatus: observed?.status,
      bookingId: ownerBooking.id,
    })
  }
  assert.equal(confirmResponse.status, 200, `owner confirms booking: ${JSON.stringify(confirmed)}`)
  assert.equal(confirmed.status, 'confirmed')

  const invalidTransition = await expectJson(await request(
    baseUrl,
    `/api/admin/bookings/${ownerBooking.id}/status`,
    {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ status: 'confirmed' }),
    },
  ), 409, 'invalid owner status transition')
  assert.equal(invalidTransition.error, 'invalid_transition')

  const ownerServices = await expectJson(await request(baseUrl, '/api/admin/services', {
    headers: ownerHeaders,
  }), 200, 'owner service list')
  assert.ok(ownerServices.services.some((service) => service.id === '11111111-1111-4111-8111-111111111111'))

  const createdService = await expectJson(await request(baseUrl, '/api/admin/services', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      name: 'Integration add-on',
      description: 'Synthetic admin test service',
      durationMinutes: 45,
      priceAmount: 12500,
      priceCurrency: 'IRR',
      isActive: true,
      sortOrder: 10,
    }),
  }), 201, 'owner creates service')
  assert.match(createdService.id, /^[0-9a-f-]{36}$/i)

  await expectJson(await request(baseUrl, `/api/admin/services/${createdService.id}`, {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({ name: 'Updated integration add-on', isActive: false }),
  }), 200, 'owner updates service')
  const updatedServices = await expectJson(await request(baseUrl, '/api/admin/services', {
    headers: ownerHeaders,
  }), 200, 'updated owner service list')
  const updatedService = updatedServices.services.find((service) => service.id === createdService.id)
  assert.equal(updatedService.name, 'Updated integration add-on')
  assert.equal(updatedService.isActive, false)

  const initialAdminSchedule = await expectJson(await request(baseUrl, '/api/admin/schedule', {
    headers: ownerHeaders,
  }), 200, 'owner schedule overview')
  assert.equal(initialAdminSchedule.settings.timezone, 'UTC')

  const timezoneConflict = await expectJson(await request(baseUrl, '/api/admin/settings', {
    method: 'PUT',
    headers: ownerHeaders,
    body: JSON.stringify({
      timezone: 'Europe/Berlin',
      slotIntervalMinutes: 30,
      minBookingNoticeMinutes: 0,
      bookingWindowDays: 30,
      bufferMinutes: 0,
    }),
  }), 409, 'timezone cannot change with an active booking')
  assert.equal(timezoneConflict.error, 'timezone_has_bookings')

  const savedSettings = await expectJson(await request(baseUrl, '/api/admin/settings', {
    method: 'PUT',
    headers: ownerHeaders,
    body: JSON.stringify({
      timezone: 'UTC',
      slotIntervalMinutes: 30,
      minBookingNoticeMinutes: 0,
      bookingWindowDays: 30,
      bufferMinutes: 0,
    }),
  }), 200, 'owner updates salon settings')
  assert.equal(savedSettings.settings.timezone, 'UTC')
  assert.equal(savedSettings.settings.slotIntervalMinutes, 30)

  const weeklyUpdate = await expectJson(await request(
    baseUrl,
    `/api/admin/schedule/weekly/${weekday}`,
    {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        isClosed: false,
        intervals: [
          { startsAt: '09:00', endsAt: '12:00' },
          { startsAt: '13:00', endsAt: '17:00' },
        ],
      }),
    },
  ), 200, 'owner saves split weekly hours')
  assert.equal(weeklyUpdate.ok, true)

  const overlappingHours = await expectJson(await request(
    baseUrl,
    `/api/admin/schedule/weekly/${weekday}`,
    {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        isClosed: false,
        intervals: [
          { startsAt: '09:00', endsAt: '13:00' },
          { startsAt: '12:00', endsAt: '17:00' },
        ],
      }),
    },
  ), 400, 'overlapping weekly intervals are rejected')
  assert.equal(overlappingHours.error, 'invalid_hours')

  const scheduleAfterSplit = await expectJson(await request(baseUrl, '/api/admin/schedule', {
    headers: ownerHeaders,
  }), 200, 'owner reads split weekly hours')
  const configuredDay = scheduleAfterSplit.weeklyHours.find((item) => item.weekday === weekday)
  assert.deepEqual(configuredDay.intervals, [
    { startsAt: '09:00', endsAt: '12:00' },
    { startsAt: '13:00', endsAt: '17:00' },
  ])

  const splitAvailability = await expectJson(await request(baseUrl, availabilityPath), 200, 'availability respects split hours')
  assert.ok(splitAvailability.slots.includes('13:00'), 'afternoon interval should be bookable')
  assert.equal(splitAvailability.slots.includes('12:00'), false, 'break must not be bookable')

  console.log('Checking owner weekly-hour conflict guards beyond the previous 2,000-row cap...')
  const weeklyOverflowDates = [0, 7, 14, 21].map((offset) => addDateKeyDaysForTest(date, offset))
  const weeklyOverflowSeedSql = `
    WITH RECURSIVE slots(x) AS (
      VALUES (0)
      UNION ALL
      SELECT x + 1 FROM slots WHERE x < 499
    ),
    dates(day_index, date_value) AS (
      VALUES
        (0, '${weeklyOverflowDates[0]}'),
        (1, '${weeklyOverflowDates[1]}'),
        (2, '${weeklyOverflowDates[2]}'),
        (3, '${weeklyOverflowDates[3]}')
    )
    INSERT INTO bookings (
      id, reference_code, service_id, client_name, client_phone,
      starts_at, ends_at, status, client_note
    )
    SELECT
      'weekly-overflow-' || dates.day_index || '-' || slots.x,
      'SB-' || printf('%07d', 8000000 + dates.day_index * 500 + slots.x),
      '11111111-1111-4111-8111-111111111111',
      'Synthetic weekly overflow QA',
      '+491234567899',
      strftime('%Y-%m-%dT%H:%M:%SZ', dates.date_value || ' 00:00:00', '+' || slots.x || ' minutes'),
      strftime('%Y-%m-%dT%H:%M:%SZ', dates.date_value || ' 00:00:00', '+' || (slots.x + 1) || ' minutes'),
      'pending',
      ''
    FROM dates CROSS JOIN slots;
    INSERT INTO bookings (
      id, reference_code, service_id, client_name, client_phone,
      starts_at, ends_at, status, client_note
    ) VALUES (
      'weekly-overflow-late', 'SB-8002000', '11111111-1111-4111-8111-111111111111',
      'Synthetic weekly overflow QA', '+491234567899',
      '${weeklyOverflowDates[3]}T23:30:00.000Z', '${weeklyOverflowDates[3]}T23:31:00.000Z',
      'pending', ''
    );
  `
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command', weeklyOverflowSeedSql,
  ])

  const expandedWeeklyHours = await expectJson(await request(
    baseUrl,
    `/api/admin/schedule/weekly/${weekday}`,
    {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        isClosed: false,
        intervals: [{ startsAt: '00:00', endsAt: '23:59' }],
      }),
    },
  ), 200, 'weekly hours may expand to contain every future booking')
  assert.equal(expandedWeeklyHours.ok, true)

  const cappedWeeklyHours = await expectJson(await request(
    baseUrl,
    `/api/admin/schedule/weekly/${weekday}`,
    {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        isClosed: false,
        intervals: [{ startsAt: '00:00', endsAt: '23:00' }],
      }),
    },
  ), 409, 'weekly-hour guard must inspect bookings beyond the previous 2,000-row cap')
  assert.equal(cappedWeeklyHours.error, 'hours_conflict')

  const exceptionDateObject = new Date(`${date}T00:00:00.000Z`)
  exceptionDateObject.setUTCDate(exceptionDateObject.getUTCDate() + 1)
  const exceptionDate = [
    String(exceptionDateObject.getUTCFullYear()).padStart(4, '0'),
    String(exceptionDateObject.getUTCMonth() + 1).padStart(2, '0'),
    String(exceptionDateObject.getUTCDate()).padStart(2, '0'),
  ].join('-')
  const exceptionCreated = await expectJson(await request(baseUrl, '/api/admin/schedule/exceptions', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      date: exceptionDate,
      isClosed: false,
      intervals: [
        { startsAt: '10:00', endsAt: '12:00' },
        { startsAt: '14:00', endsAt: '16:00' },
      ],
      note: 'Synthetic integration exception',
    }),
  }), 200, 'owner creates date exception')
  assert.equal(exceptionCreated.date, exceptionDate)

  const exceptionSchedule = await expectJson(await request(baseUrl, '/api/admin/schedule', {
    headers: ownerHeaders,
  }), 200, 'owner reads date exception')
  const savedException = exceptionSchedule.exceptions.find((item) => item.date === exceptionDate)
  assert.ok(savedException, 'date exception should be returned to owner')
  assert.deepEqual(savedException.intervals, [
    { startsAt: '10:00', endsAt: '12:00' },
    { startsAt: '14:00', endsAt: '16:00' },
  ])

  const overflowException = await expectJson(await request(baseUrl, '/api/admin/schedule/exceptions', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      date: overflowDate,
      isClosed: false,
      intervals: [{ startsAt: '09:00', endsAt: '17:00' }],
      note: 'Overflow regression fixture',
    }),
  }), 409, 'schedule exception must inspect bookings beyond the old 200-row cap')
  assert.equal(overflowException.error, 'exception_has_bookings')

  console.log('Checking owner schedule reads beyond the previous 180-exception and 1,440-interval caps...')
  const bulkExceptionStartDate = addDateKeyDaysForTest(date, 40)
  const bulkExceptionSeedSql = `
    WITH RECURSIVE days(x) AS (
      VALUES (0)
      UNION ALL
      SELECT x + 1 FROM days WHERE x < 180
    )
    INSERT INTO schedule_exceptions (
      id, local_date, starts_at, ends_at, is_closed, note
    )
    SELECT
      'bulk-exception-' || x,
      strftime('%Y-%m-%d', '${bulkExceptionStartDate}', '+' || x || ' days'),
      '00:00', '00:30', 0, 'Synthetic schedule overflow QA'
    FROM days;

    WITH RECURSIVE days(x) AS (
      VALUES (0)
      UNION ALL
      SELECT x + 1 FROM days WHERE x < 180
    ),
    positions(p) AS (
      VALUES (0)
      UNION ALL
      SELECT p + 1 FROM positions WHERE p < 7
    )
    INSERT INTO schedule_exception_intervals (
      id, exception_id, starts_at, ends_at, position
    )
    SELECT
      'bulk-interval-' || days.x || '-' || positions.p,
      'bulk-exception-' || days.x,
      printf('%02d:00', positions.p * 2),
      printf('%02d:30', positions.p * 2),
      positions.p
    FROM days CROSS JOIN positions;
  `
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command', bulkExceptionSeedSql,
  ])

  const bulkSchedule = await expectJson(await request(baseUrl, '/api/admin/schedule', {
    headers: ownerHeaders,
  }), 200, 'owner reads all high-volume schedule exceptions and intervals')
  const bulkExceptions = bulkSchedule.exceptions.filter((item) => item.id.startsWith('bulk-exception-'))
  assert.equal(bulkExceptions.length, 181,
    'schedule read must return all 181 exceptions beyond the former 180-row cap')
  assert.equal(
    bulkExceptions.reduce((count, item) => count + item.intervals.length, 0),
    1448,
    'schedule read must return all 1,448 intervals beyond the former 1,440-row cap',
  )
  assert.equal(bulkExceptions.at(-1)?.intervals.length, 8,
    'the last high-volume exception must retain all eight intervals')

  const deletedException = await expectJson(await request(
    baseUrl,
    `/api/admin/schedule/exceptions/${savedException.id}`,
    { method: 'DELETE', headers: ownerHeaders },
  ), 200, 'owner deletes date exception')
  assert.equal(deletedException.ok, true)

  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    `DELETE FROM bookings WHERE id LIKE 'overflow-%' OR id LIKE 'weekly-overflow-%';
     DELETE FROM schedule_exception_intervals WHERE exception_id LIKE 'bulk-exception-%';
     DELETE FROM schedule_exceptions WHERE id LIKE 'bulk-exception-%';`,
  ])

  const auditVerification = await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command',
    `SELECT CASE WHEN
       EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'booking.status_changed' AND entity_type = 'booking' AND entity_id = '${ownerBooking.id}')
       AND EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'service.created' AND entity_type = 'service' AND entity_id = '${createdService.id}')
       AND EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'service.updated' AND entity_type = 'service' AND entity_id = '${createdService.id}')
       AND EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'salon.settings_updated' AND entity_type = 'salon' AND entity_id = 'settings')
       AND EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'schedule.weekday_updated' AND entity_type = 'opening_hours' AND entity_id = '${weekday}')
       AND EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'schedule.exception_saved' AND entity_type = 'schedule_exception' AND entity_id = '${exceptionDate}')
       AND EXISTS (SELECT 1 FROM admin_audit_log WHERE action = 'schedule.exception_deleted' AND entity_type = 'schedule_exception' AND entity_id = '${exceptionDate}')
       THEN 'OWNER_AUDIT_VERIFIED' ELSE 'OWNER_AUDIT_MISSING' END AS result`,
  ])
  assert.match(auditVerification.stdout, /OWNER_AUDIT_VERIFIED/)
  console.log('PASS: D1 owner audit log records booking status, service CRUD, salon settings, weekly hours and schedule exception create/delete.')

  const logout = await expectJson(await request(baseUrl, '/api/admin/logout', {
    method: 'POST',
    headers: ownerHeaders,
  }), 200, 'owner logout')
  assert.equal(logout.ok, true)
  const revokedSession = await expectJson(await request(baseUrl, '/api/admin/me', {
    headers: ownerHeaders,
  }), 401, 'revoked owner session')
  assert.equal(revokedSession.error, 'unauthorized')

  const loginResponse = await loginWithChallenge(baseUrl, 'integration-owner', adminPassword, { origin })
  const loggedIn = await expectJson(loginResponse, 200, 'owner login')
  assert.equal(loggedIn.user.username, 'integration-owner')
  const loginCookie = (loginResponse.headers.get('set-cookie') ?? '').split(';', 1)[0]
  assert.match(loginCookie, /^__Host-salon_session=[0-9a-f]{64}$/i)
  const authenticatedAgain = await expectJson(await request(baseUrl, '/api/admin/me', {
    headers: { cookie: loginCookie },
  }), 200, 'owner login session')
  assert.equal(authenticatedAgain.user.username, 'integration-owner')

  const crossOrigin = await expectJson(await request(baseUrl, '/api/public/bookings/lookup', {
    method: 'POST',
    headers: { origin: 'https://attacker.invalid' },
    body: JSON.stringify({ reference: booking.reference, managementToken: booking.managementToken }),
  }), 403, 'cross-origin lookup')
  assert.equal(crossOrigin.error, 'forbidden_origin')

  const invalidCredential = await expectJson(await request(baseUrl, '/api/public/bookings/lookup', {
    method: 'POST',
    headers: managementHeaders,
    body: JSON.stringify({ reference: booking.reference, managementToken: '0'.repeat(64) }),
  }), 404, 'invalid management token')
  assert.equal(invalidCredential.error, 'booking_access_invalid')

  const lookup = await expectJson(await request(baseUrl, '/api/public/bookings/lookup', {
    method: 'POST',
    headers: managementHeaders,
    body: JSON.stringify({ reference: booking.reference, managementToken: booking.managementToken }),
  }), 200, 'customer lookup')
  assert.equal(lookup.booking.reference, booking.reference)
  assert.equal(lookup.booking.serviceName, 'Integration service')
  assert.equal(lookup.booking.durationMinutes, 30)
  assert.equal(lookup.booking.status, 'confirmed')
  for (const privateField of ['name', 'phone', 'note', 'clientName', 'clientPhone', 'clientNote']) {
    assert.equal(Object.hasOwn(lookup.booking, privateField), false, `customer lookup must not expose ${privateField}`)
  }

  const cancelled = await expectJson(await request(baseUrl, '/api/public/bookings/cancel', {
    method: 'POST',
    headers: managementHeaders,
    body: JSON.stringify({ reference: booking.reference, managementToken: booking.managementToken }),
  }), 200, 'customer cancellation')
  assert.equal(cancelled.booking.status, 'cancelled')

  const repeatedCancel = await expectJson(await request(baseUrl, '/api/public/bookings/cancel', {
    method: 'POST',
    headers: managementHeaders,
    body: JSON.stringify({ reference: booking.reference, managementToken: booking.managementToken }),
  }), 200, 'idempotent cancellation')
  assert.equal(repeatedCancel.alreadyCancelled, true)

  const reopenedAvailability = await expectJson(
    await request(baseUrl, availabilityPath),
    200,
    'availability after cancellation',
  )
  assert.ok(
    reopenedAvailability.slots.includes('09:00'),
    'cancelling a booking should release its slot',
  )

  console.log('Checking that later service name and duration edits do not rewrite existing booking details...')
  await expectJson(await request(baseUrl, '/api/admin/services/11111111-1111-4111-8111-111111111111', {
    method: 'PATCH',
    headers: { origin, cookie: loginCookie },
    body: JSON.stringify({ name: 'Renamed integration service', durationMinutes: 90 }),
  }), 200, 'owner edits service name and duration after booking')

  const customerAfterServiceEdit = await expectJson(await request(baseUrl, '/api/public/bookings/lookup', {
    method: 'POST',
    headers: managementHeaders,
    body: JSON.stringify({ reference: booking.reference, managementToken: booking.managementToken }),
  }), 200, 'customer lookup after service duration edit')
  assert.equal(customerAfterServiceEdit.booking.durationMinutes, 30,
    'customer lookup must show the duration reserved at booking time')
  assert.equal(customerAfterServiceEdit.booking.serviceName, 'Integration service',
    'customer lookup must show the service name saved at booking time')

  const ownerBookingsAfterServiceEdit = await expectJson(await request(
    baseUrl,
    `/api/admin/bookings?from=${date}&to=${date}`,
    { headers: { origin, cookie: loginCookie } },
  ), 200, 'owner booking list after service duration edit')
  const ownerBookingAfterServiceEdit = ownerBookingsAfterServiceEdit.bookings.find(
    (item) => item.reference === booking.reference,
  )
  assert.equal(ownerBookingAfterServiceEdit?.durationMinutes, 30,
    'owner booking list must show the duration reserved at booking time')
  assert.equal(ownerBookingAfterServiceEdit?.service, 'Integration service',
    'owner booking list must show the service name saved at booking time')

  console.log('Checking exact elapsed booking duration across spring-forward and fall-back clock changes...')
  const dstSeedSql = `
    UPDATE salon_settings SET setting_value = 'Europe/Berlin' WHERE setting_key = 'local_timezone';
    UPDATE salon_settings SET setting_value = '365' WHERE setting_key = 'booking_window_days';
    INSERT INTO services (
      id, name, description, duration_minutes, price_amount, price_currency, is_active, sort_order
    ) VALUES (
      'dst-integration-service', 'DST integration service', '', 90, 25000, 'EUR', 1, 10
    );
    INSERT INTO schedule_exceptions (id, local_date, starts_at, ends_at, is_closed, note)
    VALUES
      ('dst-spring-exception', '2027-03-28', '01:00', '04:00', 0, 'Synthetic DST spring-forward QA'),
      ('dst-fall-exception', '2027-10-31', '01:00', '03:30', 0, 'Synthetic DST fall-back QA');
    INSERT INTO schedule_exception_intervals (id, exception_id, position, starts_at, ends_at)
    VALUES
      ('dst-spring-interval', 'dst-spring-exception', 0, '01:00', '04:00'),
      ('dst-fall-interval', 'dst-fall-exception', 0, '01:00', '03:30');
  `
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
    '--config', configPath, '--command', dstSeedSql,
  ])

  const verifyDstBookingDuration = async (dateKey, idempotencyKey, label) => {
    const availability = await expectJson(await request(
      baseUrl,
      `/api/public/availability?date=${dateKey}&serviceId=dst-integration-service`,
    ), 200, `${label} availability`)
    assert.ok(availability.slots.includes('01:30'), `${label} should offer the 01:30 slot`)

    const created = await expectJson(await request(baseUrl, '/api/public/bookings', {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify({
        serviceId: 'dst-integration-service',
        date: dateKey,
        time: '01:30',
        name: 'Synthetic DST Client',
        phone: '+491234567899',
        note: '',
      }),
    }), 201, `${label} booking creation`)

    const durationCheck = await runWrangler([
      'd1', 'execute', 'salon-booking', '--local', '--persist-to', persistPath,
      '--config', configPath, '--command',
      `SELECT CASE WHEN
         CAST(strftime('%s', ends_at) AS INTEGER) - CAST(strftime('%s', starts_at) AS INTEGER) = 5400
         THEN 'ELAPSED_90_MINUTES' ELSE 'ELAPSED_DURATION_MISMATCH' END AS result
       FROM bookings WHERE reference_code = '${created.booking.reference}'`,
    ])
    assert.match(durationCheck.stdout, /ELAPSED_90_MINUTES/,
      `${label} booking must occupy exactly 90 real minutes in D1`)
  }

  await verifyDstBookingDuration('2027-03-28', 'd'.repeat(64), 'spring-forward')
  await verifyDstBookingDuration('2027-10-31', 'e'.repeat(64), 'fall-back')

  const exportConfigPath = join(tempDirectory, 'wrangler-export.toml')
  await writeFile(exportConfigPath, [
    'name = "salon-booking-export-test"',
    '',
    '[[d1_databases]]',
    'binding = "DB"',
    'database_name = "salon-booking"',
    'database_id = "00000000-0000-4000-8000-000000000001"',
    '',
  ].join('\n'), 'utf8')

  const backupPath = join(tempDirectory, 'salon-booking-local-backup.sql')
  await runWrangler([
    'd1', 'export', 'salon-booking', '--local',
    '--config', exportConfigPath, '--output', backupPath,
  ])
  const backupSql = await readFile(backupPath, 'utf8')
  assert.match(backupSql, /CREATE TABLE.*bookings/i, 'D1 export should include the bookings schema')

  const restorePath = join(tempDirectory, 'restored-d1-state')
  await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', restorePath,
    '--config', exportConfigPath, '--file', backupPath,
  ])
  const restoreVerification = await runWrangler([
    'd1', 'execute', 'salon-booking', '--local', '--persist-to', restorePath,
    '--config', exportConfigPath, '--command',
    `SELECT CASE WHEN EXISTS (SELECT 1 FROM bookings WHERE reference_code = '${booking.reference}' AND status = 'cancelled') AND EXISTS (SELECT 1 FROM admin_users WHERE username = 'integration-owner') THEN 'RESTORE_VERIFIED' ELSE 'RESTORE_MISMATCH' END AS result`,
  ])
  assert.match(restoreVerification.stdout, /RESTORE_VERIFIED/)

  console.log('PASS: local Worker + D1 migrations, public booking lifecycle, customer self-service, owner authentication and APIs, schedule management, expired-record pruning, and local D1 export/restore smoke test.')
} catch (error) {
  console.error(error)
  if (workerLogs) console.error(workerLogs)
  process.exitCode = 1
} finally {
  if (workerProcess && workerProcess.exitCode === null && workerProcess.signalCode === null) {
    const exited = once(workerProcess, 'exit')
    terminateProcessTree(workerProcess, 'SIGTERM')
    await Promise.race([
      exited,
      new Promise((resolvePromise) => setTimeout(resolvePromise, 5_000)),
    ])
    if (workerProcess.exitCode === null && workerProcess.signalCode === null) {
      terminateProcessTree(workerProcess, 'SIGKILL')
    }
  }
  await rm(configPath, { force: true })
  await rm(tempDirectory, { recursive: true, force: true })
}
