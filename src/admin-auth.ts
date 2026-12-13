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

/** Build the same PBKDF2 verifier format used by the existing D1 admin records. */
export const createPasswordHash = async (password: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const derivedKey = await derivePasswordKey(password, salt, PASSWORD_ITERATIONS)
  return `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${toHex(salt)}$${toHex(derivedKey)}`
}

/** Prove knowledge of the password-derived key without sending the password or verifier. */
export const createLoginProof = async (
  password: string,
  username: string,
  challenge: string,
  saltHex: string,
  iterations: number,
): Promise<string> => {
  if (!/^[0-9a-f]{64}$/i.test(challenge)) throw new Error('درخواست امن ورود منقضی یا نامعتبر است.')
  const derivedKey = await derivePasswordKey(password, fromHex(saltHex), iterations)
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    derivedKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    hmacKey,
    encoder.encode(`salon-admin-login-v1:${username}:${challenge}`),
  )
  return toHex(new Uint8Array(signature))
}
