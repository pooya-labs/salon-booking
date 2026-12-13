import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'
import {
  clearSessionCookie,
  constantTimeEqual,
  parsePasswordHash,
  upgradePasswordHash,
  verifyPasswordProof,
  createSessionToken,
  getSessionCookie,
  isSameOriginRequest,
  sessionCookie,
  sha256Hex,
  validAdminUsername,
} from '../worker/admin-security.ts'

test('legacy PBKDF2 verifiers upgrade to SCRAM stored keys and validate client proofs', async () => {
  const password = '48273915'
  const salt = randomBytes(16)
  const derivedKey = pbkdf2Sync(password, salt, 600_000, 32, 'sha256')
  const legacyHash = `pbkdf2-sha256$600000$${salt.toString('hex')}$${derivedKey.toString('hex')}`
  const challenge = 'ab'.repeat(32)
  const username = 'shayan'
  const authMessage = `salon-admin-login-v1:${username}:${challenge}`
  const clientKey = createHmac('sha256', derivedKey).update('Client Key').digest()
  const storedKey = createHash('sha256').update(clientKey).digest()
  const clientSignature = createHmac('sha256', storedKey).update(authMessage).digest()
  const proof = Buffer.from(clientKey.map((value, index) => value ^ clientSignature[index])).toString('hex')

  const legacyParsed = parsePasswordHash(legacyHash)
  assert.ok(legacyParsed)
  assert.equal(legacyParsed.format, 'legacy')
  const upgraded = await upgradePasswordHash(legacyHash)
  assert.ok(upgraded)
  assert.ok(upgraded.startsWith('pbkdf2-scram-sha256$600000$'))

  const parsed = parsePasswordHash(upgraded)
  assert.ok(parsed)
  assert.equal(parsed.format, 'scram')
  assert.equal(parsed.saltHex, salt.toString('hex'))
  assert.equal(parsed.verifier.toString(), storedKey.toString())
  assert.equal(await verifyPasswordProof(parsed.verifier, username, challenge, proof), true)
  assert.equal(await verifyPasswordProof(parsed.verifier, username, challenge, '0'.repeat(64)), false)
  assert.equal(await verifyPasswordProof(parsed.verifier, 'other-user', challenge, proof), false)
  assert.equal(parsePasswordHash('not-a-valid-hash'), null)
  assert.equal(parsePasswordHash(legacyHash.replace('$600000$', '$100000$')), null)
})
test('session tokens are unpredictable-looking, 256-bit hex values', () => {
  const first = createSessionToken()
  const second = createSessionToken()
  assert.match(first, /^[0-9a-f]{64}$/)
  assert.notEqual(first, second)
})

test('session cookies use host-only secure attributes and expire cleanly', () => {
  const token = createSessionToken()
  const cookie = sessionCookie(token, 43200)
  assert.match(cookie, /^__Host-salon_session=/)
  assert.match(cookie, /Path=\//)
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /Secure/)
  assert.match(cookie, /SameSite=Strict/)
  assert.match(clearSessionCookie(), /Max-Age=0/)
})

test('session parser ignores unrelated and malformed cookies', () => {
  const token = createSessionToken()
  const request = new Request('https://salon.example/admin', {
    headers: { cookie: `theme=dark; __Host-salon_session=${token}; other=value` },
  })
  assert.equal(getSessionCookie(request), token)
  const malformed = new Request('https://salon.example/admin', {
    headers: { cookie: '__Host-salon_session=not-a-token' },
  })
  assert.equal(getSessionCookie(malformed), null)
})

test('mutating requests require a matching origin', () => {
  const same = new Request('https://salon.example/api/admin/login', {
    method: 'POST',
    headers: { origin: 'https://salon.example', 'sec-fetch-site': 'same-origin' },
  })
  const cross = new Request('https://salon.example/api/admin/login', {
    method: 'POST',
    headers: { origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site' },
  })
  const missing = new Request('https://salon.example/api/admin/login', { method: 'POST' })
  assert.equal(isSameOriginRequest(same), true)
  assert.equal(isSameOriginRequest(cross), false)
  assert.equal(isSameOriginRequest(missing), false)
})

test('constant-time token comparison and username validation reject malformed values', () => {
  assert.equal(constantTimeEqual('same-secret', 'same-secret'), true)
  assert.equal(constantTimeEqual('same-secret', 'wrong-secret'), false)
  assert.equal(constantTimeEqual('short', 'longer'), false)
  assert.equal(validAdminUsername('salon.owner_1'), true)
  assert.equal(validAdminUsername('x'), false)
  assert.equal(validAdminUsername('not a username'), false)
})


test('customer management credentials are random 256-bit secrets stored as one-way digests', async () => {
  const token = createSessionToken()
  const digest = await sha256Hex(token)
  assert.match(token, /^[0-9a-f]{64}$/)
  assert.match(digest, /^[0-9a-f]{64}$/)
  assert.notEqual(digest, token)
  assert.equal(await sha256Hex(token), digest)
})
