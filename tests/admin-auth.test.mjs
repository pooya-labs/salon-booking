import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, pbkdf2Sync } from 'node:crypto'
import { createLoginProof, createPasswordHash } from '../src/admin-auth.ts'

test('browser password hashing preserves the existing PBKDF2-SHA256 storage format', async () => {
  const password = '48273915'
  const hash = await createPasswordHash(password)
  const [algorithm, iterations, saltHex, derivedHex] = hash.split('$')
  assert.equal(algorithm, 'pbkdf2-sha256')
  assert.equal(iterations, '600000')
  assert.match(saltHex, /^[0-9a-f]{32}$/)
  assert.equal(
    Buffer.from(derivedHex, 'hex').toString('hex'),
    pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), 600_000, 32, 'sha256').toString('hex'),
  )
})

test('browser challenge proof matches a server-side HMAC verification', async () => {
  const password = '48273915'
  const username = 'shayan'
  const challenge = 'a1'.repeat(32)
  const saltHex = '0102030405060708090a0b0c0d0e0f10'
  const proof = await createLoginProof(password, username, challenge, saltHex, 600_000)
  const key = pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), 600_000, 32, 'sha256')
  const expected = createHmac('sha256', key)
    .update(`salon-admin-login-v1:${username}:${challenge}`)
    .digest('hex')
  assert.equal(proof, expected)
})
