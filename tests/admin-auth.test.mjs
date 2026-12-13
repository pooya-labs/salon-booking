import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto'
import { createLoginProof, createPasswordHash } from '../src/admin-auth.ts'

test('browser password hashing stores only the SCRAM stored key', async () => {
  const password = '48273915'
  const hash = await createPasswordHash(password)
  const [algorithm, iterations, saltHex, storedKeyHex] = hash.split('$')
  assert.equal(algorithm, 'pbkdf2-scram-sha256')
  assert.equal(iterations, '600000')
  assert.match(saltHex, /^[0-9a-f]{32}$/)

  const saltedPassword = pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), 600_000, 32, 'sha256')
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest()
  const expectedStoredKey = createHash('sha256').update(clientKey).digest('hex')
  assert.equal(storedKeyHex, expectedStoredKey)
  assert.notEqual(storedKeyHex, saltedPassword.toString('hex'))
})

test('browser challenge proof matches SCRAM-style server verification', async () => {
  const password = '48273915'
  const username = 'shayan'
  const challenge = 'a1'.repeat(32)
  const saltHex = '0102030405060708090a0b0c0d0e0f10'
  const proof = await createLoginProof(password, username, challenge, saltHex, 600_000)

  const saltedPassword = pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), 600_000, 32, 'sha256')
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest()
  const storedKey = createHash('sha256').update(clientKey).digest()
  const signature = createHmac('sha256', storedKey)
    .update(`salon-admin-login-v1:${username}:${challenge}`)
    .digest()
  const expectedProof = Buffer.from(clientKey.map((value, index) => value ^ signature[index])).toString('hex')
  assert.equal(proof, expectedProof)
})
