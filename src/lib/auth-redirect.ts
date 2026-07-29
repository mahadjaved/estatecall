/**
 * Origin resolution for Supabase auth redirects (email confirmation, magic
 * links, password recovery).
 *
 * Whatever we hand to Supabase as `emailRedirectTo` must be an absolute URL
 * that is also listed in the project's "Redirect URLs" allow-list, otherwise
 * Supabase silently falls back to the Site URL and the link lands somewhere
 * that cannot complete the exchange.
 */

/** Browser-side origin for `emailRedirectTo`. */
export function authCallbackUrl(next = '/admin'): string {
  const explicit = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim()
  const origin = explicit
    ? explicit.startsWith('http')
      ? explicit.replace(/\/+$/, '')
      : `https://${explicit.replace(/\/+$/, '')}`
    : typeof window !== 'undefined'
      ? window.location.origin
      : 'http://localhost:3000'

  return `${origin}/auth/callback?next=${encodeURIComponent(next)}`
}

/** Server-side origin used when redirecting out of /auth/callback. */
export function resolveAuthBaseUrl(request: Request): string {
  const explicit = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim()
  if (explicit) {
    return explicit.startsWith('http')
      ? explicit.replace(/\/+$/, '')
      : `https://${explicit.replace(/\/+$/, '')}`
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  if (forwardedHost) return `${forwardedProto || 'https'}://${forwardedHost}`

  const host = request.headers.get('host')?.trim()
  if (host) {
    const proto = new URL(request.url).protocol.replace(':', '')
    return `${proto}://${host}`
  }

  return 'http://localhost:3000'
}
