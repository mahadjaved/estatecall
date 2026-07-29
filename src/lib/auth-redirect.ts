import {
  configuredPublicOrigin,
  normalizePublicOrigin,
  resolveRequestOrigin,
} from '@/lib/public-url'

/**
 * Origin resolution for Supabase auth redirects (email confirmation, magic
 * links, password recovery).
 *
 * Whatever we hand to Supabase as `emailRedirectTo` must be an absolute URL
 * that is also listed in the project's "Redirect URLs" allow-list, otherwise
 * Supabase silently falls back to the Site URL.
 */

/** Build the callback URL without hand-concatenating or double-encoding it. */
export function buildAuthCallbackUrl(origin: string, next = '/admin'): string {
  const normalizedOrigin = normalizePublicOrigin(origin)
  if (!normalizedOrigin) throw new Error('A valid public application origin is required')

  const callback = new URL('/auth/callback', normalizedOrigin)
  callback.searchParams.set('next', next)
  return callback.toString()
}

/**
 * Browser-side callback for email confirmation.
 *
 * The live browser origin is authoritative. In particular, a stale localhost
 * build variable must never override the custom domain the invitee is using.
 */
export function authCallbackUrl(next = '/admin'): string {
  const origin = typeof window !== 'undefined'
    ? window.location.origin
    : configuredPublicOrigin()

  if (!origin) {
    throw new Error('NEXT_PUBLIC_APP_URL is required when building an auth callback outside the browser')
  }

  return buildAuthCallbackUrl(origin, next)
}

/**
 * Server-side origin used when redirecting out of /auth/callback.
 * Keeping the redirect on the request origin also keeps the newly issued auth
 * cookies on the same custom domain.
 */
export function resolveAuthBaseUrl(request: Request): string {
  return resolveRequestOrigin(request)
}
