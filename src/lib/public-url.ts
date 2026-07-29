const HTTP_PROTOCOLS = new Set(['http:', 'https:'])

/**
 * Normalize a configured app URL to an HTTP(S) origin.
 *
 * Public URL environment variables are commonly entered without a scheme or
 * with a trailing slash. Keeping that cleanup in one place prevents auth and
 * invite links from drifting. Paths, query strings, credentials, and hashes
 * are deliberately discarded/rejected: this application is deployed at an
 * origin, not beneath a base path.
 */
export function normalizePublicOrigin(value: string | null | undefined): string | null {
  const raw = value?.trim()
  if (!raw) return null

  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(raw)
  const candidate = hasScheme ? raw : `${looksLikeLocalAuthority(raw) ? 'http' : 'https'}://${raw}`

  try {
    const parsed = new URL(candidate)
    if (!HTTP_PROTOCOLS.has(parsed.protocol) || parsed.username || parsed.password) return null
    return parsed.origin
  } catch {
    return null
  }
}

/** The explicit canonical origin configured for browser and server fallbacks. */
export function configuredPublicOrigin(): string | null {
  return normalizePublicOrigin(
    process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL
  )
}

/**
 * Return the public origin on which this request was received.
 *
 * The incoming host intentionally wins over environment variables. This is
 * what makes a newly attached custom domain work immediately and prevents a
 * stale NEXT_PUBLIC_APP_URL=http://localhost:3000 value from leaking into
 * links or post-auth redirects. X-Forwarded-* is preferred for conventional
 * reverse proxies; malformed forwarding headers are ignored.
 */
export function resolveRequestOrigin(request: Request): string {
  const requestUrl = new URL(request.url)
  const forwardedHost = firstHeaderValue(request.headers.get('x-forwarded-host'))
  const forwardedProto = firstHeaderValue(request.headers.get('x-forwarded-proto'))
  const requestProtocol = HTTP_PROTOCOLS.has(requestUrl.protocol) ? requestUrl.protocol.slice(0, -1) : 'https'
  const protocol = forwardedProto === 'http' || forwardedProto === 'https'
    ? forwardedProto
    : requestProtocol

  const forwardedOrigin = originFromHost(forwardedHost, protocol)
  if (forwardedOrigin) return forwardedOrigin

  const hostOrigin = originFromHost(firstHeaderValue(request.headers.get('host')), requestProtocol)
  if (hostOrigin) return hostOrigin

  const directOrigin = normalizePublicOrigin(requestUrl.origin)
  if (directOrigin) return directOrigin

  const configured = configuredPublicOrigin()
  if (configured) return configured

  const vercel = normalizePublicOrigin(
    process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
  )
  if (vercel) return vercel

  throw new Error('Unable to determine the application public origin')
}

function firstHeaderValue(value: string | null): string | null {
  return value?.split(',')[0]?.trim() || null
}

function originFromHost(host: string | null, protocol: string): string | null {
  // Host headers are authorities only. Reject URL syntax that could turn this
  // into credentials, a path, a query, or a fragment before parsing it.
  if (!host || /[\s/@?#\\]/.test(host)) return null
  return normalizePublicOrigin(`${protocol}://${host}`)
}

function looksLikeLocalAuthority(value: string): boolean {
  const authority = value.split(/[/?#]/, 1)[0].toLowerCase()
  const hostname = authority.startsWith('[')
    ? authority.slice(0, authority.indexOf(']') + 1)
    : authority.split(':', 1)[0]

  return hostname === 'localhost'
    || hostname === '[::1]'
    || hostname === '0.0.0.0'
    || hostname.startsWith('127.')
}
