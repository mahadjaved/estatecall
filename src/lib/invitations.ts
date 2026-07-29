import { createHash, randomBytes } from 'node:crypto'
import {
  normalizePermissions,
  PERMISSION_KEYS,
  type PermissionSet,
} from '@/lib/permissions'
import { resolveRequestOrigin } from '@/lib/public-url'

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
 * The host that received the request wins so links created through a custom
 * domain stay on that domain, even if an old deployment variable still says
 * localhost. Proxy and malformed-host handling lives in the shared resolver
 * used by the Supabase auth callback as well.
 */
export function resolveInviteBaseUrl(request: Request): string {
  return resolveRequestOrigin(request)
}
