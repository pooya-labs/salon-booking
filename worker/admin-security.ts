const textEncoder = new TextEncoder()
export const ADMIN_PASSWORD_ITERATIONS = 600_000

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

const fromHex = (value: string): Uint8Array | null => {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null
  const bytes = new Uint8Array(value.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

export interface ParsedPasswordHash {
  format: 'legacy' | 'scram'
  iterations: number
  saltHex: string
  verifier: Uint8Array
}

/**
 * Read both the original PBKDF2 verifier and the upgraded SCRAM-style verifier.
 * The legacy form is upgraded on first challenge; no PBKDF2 derivation occurs
 * inside Cloudflare Workers.
 */
export const parsePasswordHash = (encoded: string): ParsedPasswordHash | null => {
  if (typeof encoded !== 'string' || encoded.length > 256) return null
  const [algorithm, iterationText, saltText, verifierText, extra] = encoded.split('$')
  const format = algorithm === 'pbkdf2-sha256'
    ? 'legacy'
    : algorithm === 'pbkdf2-scram-sha256'
      ? 'scram'
      : null
  if (
    extra !== undefined ||
    !format ||
    Number(iterationText) !== ADMIN_PASSWORD_ITERATIONS
  ) return null

  const salt = fromHex(saltText)
  const verifier = fromHex(verifierText)
  if (!salt || salt.length !== 16 || !verifier || verifier.length !== 32) return null

  return { format, iterations: ADMIN_PASSWORD_ITERATIONS, saltHex: saltText.toLowerCase(), verifier }
}

const hmacBytes = async (keyBytes: Uint8Array, value: string): Promise<Uint8Array> => {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(value))
  return new Uint8Array(signature)
}

/**
 * Convert a legacy PBKDF2 output into a SCRAM-style stored key. The stored
 * value can verify proofs but cannot itself be used as the client's HMAC key.
 */
export const upgradePasswordHash = async (encoded: string): Promise<string | null> => {
  const parsed = parsePasswordHash(encoded)
  if (!parsed) return null
  if (parsed.format === 'scram') return encoded

  const clientKey = await hmacBytes(parsed.verifier, 'Client Key')
  const storedKey = new Uint8Array(await crypto.subtle.digest('SHA-256', clientKey))
  clientKey.fill(0)
  return `pbkdf2-scram-sha256$${parsed.iterations}$${parsed.saltHex}$${toHex(storedKey)}`
}

/**
 * Verify a SCRAM-style client proof. Only SHA-256/HMAC runs in Workers;
 * the 600,000-round PBKDF2 operation stays on the trusted client.
 */
export const verifyPasswordProof = async (
  storedKey: Uint8Array,
  username: string,
  challenge: string,
  proof: string,
): Promise<boolean> => {
  if (storedKey.length !== 32 || !/^[0-9a-f]{64}$/i.test(challenge) || !/^[0-9a-f]{64}$/i.test(proof)) {
    return false
  }

  const clientProof = fromHex(proof)
  if (!clientProof || clientProof.length !== 32) return false
  const authMessage = `salon-admin-login-v1:${username}:${challenge}`
  const clientSignature = await hmacBytes(storedKey, authMessage)
  const clientKey = new Uint8Array(32)
  for (let index = 0; index < clientKey.length; index += 1) {
    clientKey[index] = clientProof[index] ^ clientSignature[index]
  }

  const recoveredStoredKey = new Uint8Array(await crypto.subtle.digest('SHA-256', clientKey))
  clientKey.fill(0)
  clientSignature.fill(0)
  return constantTimeEqual(toHex(recoveredStoredKey), toHex(storedKey))
}

export const sha256Hex = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value))
  return toHex(new Uint8Array(digest))
}

export const hmacHex = async (secret: string, value: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(value))
  return toHex(new Uint8Array(signature))
}

export const constantTimeEqual = (left: string, right: string): boolean => {
  const a = textEncoder.encode(left)
  const b = textEncoder.encode(right)
  if (a.length !== b.length) return false

  let difference = 0
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index]
  return difference === 0
}

export const createSessionToken = (): string =>
  toHex(crypto.getRandomValues(new Uint8Array(32)))

export const getNativeSessionId = (request: Request): string | null => {
  const value = request.headers.get('x-salon-session-id')?.trim() ?? ''
  return /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9a-f]{48})$/i.test(value)
    ? value
    : null
}

export const hashNativeSessionId = (sessionId: string): Promise<string> =>
  sha256Hex(`session:${sessionId}`)

export const getSessionCookie = (request: Request): string | null => {
  const cookie = request.headers.get('cookie') ?? ''
  for (const part of cookie.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    const name = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    if (name === '__Host-salon_session' && /^[0-9a-f]{64}$/i.test(value)) return value
  }
  return null
}

export const sessionCookie = (token: string, maxAgeSeconds: number): string =>
  `__Host-salon_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`

export const clearSessionCookie = (): string =>
  '__Host-salon_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'

export const isSameOriginRequest = (request: Request): boolean => {
  const origin = request.headers.get('origin')
  // Native Android clients do not send a browser Origin header; their opaque
  // session ID is unguessable and is validated against the server-side hash.
  if (!origin) return Boolean(getNativeSessionId(request))

  try {
    const sourceOrigin = new URL(origin).origin
    const apiOrigin = new URL(request.url).origin
    if (sourceOrigin === apiOrigin) return request.headers.get('sec-fetch-site') !== 'cross-site'
    // The only cross-origin browser client is the existing GitHub Pages site.
    // Requiring the opaque session header prevents form-based cross-site writes.
    return sourceOrigin === 'https://pooya-labs.github.io' && Boolean(getNativeSessionId(request))
  } catch {
    return false
  }
}

export const validAdminUsername = (value: string): boolean =>
  /^[\p{L}\p{N}_.-]{3,32}$/u.test(value)
