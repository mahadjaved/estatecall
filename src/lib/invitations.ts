import { createHash, randomBytes } from 'node:crypto'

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

export function inviteExpiresAt(days = 7) {
  const safeDays = Math.min(Math.max(Math.floor(days || 7), 1), 365)
  return new Date(Date.now() + safeDays * 24 * 60 * 60 * 1000).toISOString()
}
