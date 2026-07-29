/**
 * Centralized site URL resolution.
 * Ensures every generated link / auth redirect points to the production domain
 * https://estatecall-six.vercel.app unless an explicit override is configured.
 */

export const PRODUCTION_URL = 'https://estatecall-six.vercel.app'

function normalize(url: string) {
  return url.replace(/\/+$/, '')
}

/**
 * Resolve base URL from environment variables.
 * Priority:
 * 1. NEXT_PUBLIC_APP_URL
 * 2. NEXT_PUBLIC_SITE_URL
 * 3. NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL
 * 4. VERCEL_PROJECT_PRODUCTION_URL
 * 5. Production fallback (https://estatecall-six.vercel.app)
 *
 * NOTE: We intentionally do NOT return VERCEL_URL (preview deployment URL)
 * by default, because the requirement is that verification links must lead
 * to https://estatecall-six.vercel.app. Preview deployments should set
 * NEXT_PUBLIC_APP_URL explicitly if they need a different origin.
 */
export function getSiteUrl(): string {
  const explicit =
    (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim()
  if (explicit) {
    return explicit.startsWith('http') ? normalize(explicit) : `https://${normalize(explicit)}`
  }

  const publicProd = (process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL || '').trim()
  if (publicProd) return `https://${normalize(publicProd)}`

  const vercelProd = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim()
  if (vercelProd) return `https://${normalize(vercelProd)}`

  return PRODUCTION_URL
}

/**
 * Resolve base URL from a Request object, preferring explicit env config first,
 * then proxy-forwarded headers, then Host header, then env, then production fallback.
 * Used for invite link generation.
 */
export function getSiteUrlForRequest(request: Request): string {
  const explicit =
    (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim()
  if (explicit) {
    return explicit.startsWith('http') ? normalize(explicit) : `https://${normalize(explicit)}`
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  if (forwardedHost) return `${forwardedProto || 'https'}://${normalize(forwardedHost)}`

  const host = request.headers.get('host')?.trim()
  if (host) {
    // If host is localhost, never return localhost — force production domain.
    // This is the core fix for the bug: verification emails were redirecting to
    // http://localhost:3000. Per requirements they must lead to
    // https://estatecall-six.vercel.app.
    if (host.includes('localhost') || host.includes('127.0.0.1')) {
      return PRODUCTION_URL
    }
    const proto = new URL(request.url).protocol.replace(':', '') || 'https'
    return `${proto}://${normalize(host)}`
  }

  // No host header (e.g., some edge runtimes) — prefer Vercel production URL if present,
  // otherwise hard fallback to the required production domain.
  const vercelProd = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim()
  if (vercelProd) return `https://${normalize(vercelProd)}`

  const publicProd = (process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL || '').trim()
  if (publicProd) return `https://${normalize(publicProd)}`

  // For any remaining VERCEL_URL (preview) deployments, still enforce production domain
  // as required by the task, unless NEXT_PUBLIC_APP_URL explicitly overrides.
  // If you want preview domains to work, set NEXT_PUBLIC_APP_URL explicitly.
  return PRODUCTION_URL
}

/**
 * Get URL for email verification redirect.
 * For invite flows we want users to return to /join/[token] after confirming.
 * For generic flows we return /auth/callback.
 */
export function getEmailRedirectUrl(path = '/admin'): string {
  return `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(path)}`
}

export function getEmailRedirectUrlForRequest(request: Request, path = '/admin'): string {
  return `${getSiteUrlForRequest(request)}/auth/callback?next=${encodeURIComponent(path)}`
}
