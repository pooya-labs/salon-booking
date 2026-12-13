const PASSWORD_ITERATIONS = 600_000
const encoder = new TextEncoder()

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

const fromHex = (value: string): Uint8Array => {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) throw new Error('اطلاعات رمزنگاری‌شده سرور معتبر نیست.')
  const bytes = new Uint8Array(value.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

const derivePasswordKey = async (password: string, salt: Uint8Array, iterations: number) => {
  if (!Number.isInteger(iterations) || iterations !== PASSWORD_ITERATIONS) {
    throw new Error('تنظیمات امن‌سازی گذرواژه معتبر نیست.')
  }
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    256,
  )
  return new Uint8Array(derived)
}

const hmacBytes = async (keyBytes: Uint8Array, message: string): Promise<Uint8Array> => {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
}

const sha256Bytes = async (value: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', value))

const xorBytes = (left: Uint8Array, right: Uint8Array): Uint8Array => {
  if (left.length !== right.length) throw new Error('اندازهٔ دادهٔ امنیتی معتبر نیست.')
  return left.map((value, index) => value ^ right[index])
}

/**
 * Build a SCRAM-style stored verifier. The database receives SHA-256(ClientKey),
 * not the PBKDF2 output or ClientKey itself.
 */
export const createPasswordHash = async (password: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const saltedPassword = await derivePasswordKey(password, salt, PASSWORD_ITERATIONS)
  const clientKey = await hmacBytes(saltedPassword, 'Client Key')
  const storedKey = await sha256Bytes(clientKey)
  saltedPassword.fill(0)
  clientKey.fill(0)
  return `pbkdf2-scram-sha256$${PASSWORD_ITERATIONS}$${toHex(salt)}$${toHex(storedKey)}`
}

/**
 * Create a SCRAM-style proof from the password and one-time server challenge.
 * Neither the password, salted PBKDF2 key, nor ClientKey is sent to the server.
 */
export const createLoginProof = async (
  password: string,
  username: string,
  challenge: string,
  saltHex: string,
  iterations: number,
): Promise<string> => {
  if (!/^[0-9a-f]{64}$/i.test(challenge)) throw new Error('درخواست امن ورود منقضی یا نامعتبر است.')
  const saltedPassword = await derivePasswordKey(password, fromHex(saltHex), iterations)
  const clientKey = await hmacBytes(saltedPassword, 'Client Key')
  const storedKey = await sha256Bytes(clientKey)
  const authMessage = `salon-admin-login-v1:${username}:${challenge}`
  const clientSignature = await hmacBytes(storedKey, authMessage)
  const proof = xorBytes(clientKey, clientSignature)

  saltedPassword.fill(0)
  clientKey.fill(0)
  storedKey.fill(0)
  clientSignature.fill(0)
  return toHex(proof)
}
