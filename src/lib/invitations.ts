import { createHash, randomBytes } from 'node:crypto'
import { getSiteUrlForRequest, PRODUCTION_URL } from './site-url'

/** Roles that can be handed out via an invite link. `owner` is never invitable. */
export const INVITABLE_ROLES = ['admin', 'agent', 'viewer'] as const
export type InvitableRole = (typeof INVITABLE_ROLES)[number]

/** Server-side cap mirrored by the invite dialog. */
export const MAX_INVITE_LABEL_LENGTH = 80

export function isInvitableRole(value: unknown): value is InvitableRole {
  return typeof value === 'string' && (INVITABLE_ROLES as readonly string[]).includes(value)
}

export function generateInviteToken() {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashInviteToken(token) }
}

export function hashInviteToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function inviteUrl(token: string, baseUrl: string) {
  return `${baseUrl.replace(/\/+$/, '')}/join/${token}`
}

/** Collapse anything unusable (NaN, negative, absurdly large) to a safe window. */
export function clampExpiryDays(days: unknown, fallback = 7) {
  const parsed = typeof days === 'number' ? days : Number(days)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.floor(parsed), 1), 90)
}

export function inviteExpiresAt(days = 7) {
  return new Date(Date.now() + clampExpiryDays(days) * 24 * 60 * 60 * 1000).toISOString()
}

/**
 * Resolve the origin invite links should point at.
 *
 * Order: explicit env config → proxy-forwarded host (Vercel/nginx/Cloudflare
 * all set this) → the raw Host header. Getting this wrong produces invite
 * links that 404, so we prefer the operator's explicit value when present.
 *
 * Fixed: previously fell back to http://localhost:3000, which caused
 * Supabase verification emails to point to localhost. Now defaults to
 * https://estatecall-six.vercel.app.
 */
export function resolveInviteBaseUrl(request: Request): string {
  return getSiteUrlForRequest(request)
}

// Re-export for callers that need the production constant directly.
export { PRODUCTION_URL }
