import { createHash, timingSafeEqual } from 'node:crypto'
import { voiceDb } from './config'
export function runtimeReady() { return !!(process.env.VOICE_RUNTIME_URL && (process.env.VOICE_SERVICE_SECRET?.length || 0) >= 32 && process.env.VOICE_CRM_URL) }
export function isRuntimeRequest(request: Request) {
  const expected = process.env.VOICE_SERVICE_SECRET || ''; const received = request.headers.get('authorization')?.replace(/^Bearer /, '') || ''
  return expected.length >= 32 && Buffer.byteLength(expected) === Buffer.byteLength(received) && timingSafeEqual(Buffer.from(expected), Buffer.from(received))
}
export function tokenHash(token: string) { return createHash('sha256').update(token).digest('hex') }
export function sessionActive(data: { status: string; expires_at: string; created_at: string }) {
  return Date.parse(data.expires_at) > Date.now() && (data.status === 'connected' || (data.status === 'starting' && Date.parse(data.created_at) > Date.now() - 60000))
}
export async function authorizedSession(request: Request, id: string, active = false) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || ''
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null
  const { data, error } = await voiceDb().from('native_voice_sessions').select('*').eq('id', id).eq('token_hash', tokenHash(token)).maybeSingle()
  if (error) throw error
  return !data || (active && !sessionActive(data)) ? null : data
}
export async function runtimeFetch(path: string, init: RequestInit = {}) {
  if (!runtimeReady()) throw new Error('Voice runtime not configured')
  const url = new URL(process.env.VOICE_RUNTIME_URL!)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid voice runtime URL')
  return fetch(`${url.href.replace(/\/$/, '')}${path}`, { ...init, redirect: 'error', headers: { ...init.headers, Authorization: `Bearer ${process.env.VOICE_SERVICE_SECRET}`, 'Content-Type': 'application/json' }, signal: init.signal || AbortSignal.timeout(25000), cache: 'no-store' })
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get('origin'); const expected = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
  try { return !!origin && new URL(origin).origin === new URL(expected).origin } catch { return false }
}
