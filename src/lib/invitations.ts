import { createHash, randomBytes } from 'node:crypto'
import {
  normalizePermissions,
  PERMISSION_KEYS,
  type PermissionSet,
} from '@/lib/permissions'

/** Server-side cap mirrored by the invite dialog. */
export const MAX_INVITE_LABEL_LENGTH = 80

/** Strictly normalize the permission JSON accepted from an owner. */
export function parseInvitePermissions(value: unknown): PermissionSet | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  for (const key of Object.keys(source)) {
    if (!(PERMISSION_KEYS as string[]).includes(key)) return null
  }
  return normalizePermissions(source)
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
