import { createHash, randomBytes } from 'node:crypto'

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
 */
export function resolveInviteBaseUrl(request: Request): string {
  const explicit = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim()
  if (explicit) {
    return explicit.startsWith('http') ? explicit.replace(/\/+$/, '') : `https://${explicit.replace(/\/+$/, '')}`
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  if (forwardedHost) return `${forwardedProto || 'https'}://${forwardedHost}`

  const host = request.headers.get('host')?.trim()
  if (host) {
    const proto = new URL(request.url).protocol.replace(':', '')
    return `${proto}://${host}`
  }

  const vercel = process.env.VERCEL_URL?.trim()
  if (vercel) return `https://${vercel}`

  return 'http://localhost:3000'
}
