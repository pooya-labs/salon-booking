const apiBaseUrl = (import.meta.env.VITE_SALON_API_URL || '').trim().replace(/\/+$/, '')
const SESSION_KEY = 'salon-booking-relay-session'

const createSessionId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

const getSessionId = (): string => {
  try {
    let value = window.localStorage.getItem(SESSION_KEY)
    if (!value) {
      value = createSessionId()
      window.localStorage.setItem(SESSION_KEY, value)
    }
    return value
  } catch {
    // The current page session remains usable when browser storage is disabled.
    return createSessionId()
  }
}

/**
 * Route the existing same-origin /api calls to the Cloudflare Worker.
 * This keeps the public GitHub Pages URL stable while Apps Script is removed
 * from the runtime. The opaque session header is shared with the Android app.
 */
if (apiBaseUrl && typeof window !== 'undefined') {
  const nativeFetch = window.fetch.bind(window)

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const sourceUrl = input instanceof Request
      ? input.url
      : new URL(String(input), window.location.href).toString()
    const source = input instanceof Request
      ? new Request(input, init)
      : new Request(sourceUrl, init)
    const sourceParsed = new URL(source.url)

    if (sourceParsed.origin !== window.location.origin || !sourceParsed.pathname.startsWith('/api/')) {
      return nativeFetch(input, init)
    }

    const target = new URL(sourceParsed.pathname + sourceParsed.search, apiBaseUrl)
    const headers = new Headers(source.headers)
    headers.set('x-salon-session-id', getSessionId())
    headers.set('accept', headers.get('accept') || 'application/json')

    const body = ['GET', 'HEAD'].includes(source.method)
      ? undefined
      : await source.clone().arrayBuffer()
    const forwarded = new Request(target, {
      method: source.method,
      headers,
      body,
      signal: source.signal,
      redirect: 'follow',
      credentials: 'omit',
      cache: 'no-store',
      mode: 'cors',
    })

    return nativeFetch(forwarded)
  }
}
