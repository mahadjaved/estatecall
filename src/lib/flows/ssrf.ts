/**
 * SSRF guard for the `webhook` flow node.
 *
 * Ported from wacrm's `src/lib/webhooks/ssrf.ts`.
 *
 * A webhook node's URL is author-controlled and the request is made by
 * *our* server, from inside the deployment's network. Without this
 * check a workspace admin could point a flow at `http://169.254.169.254/`
 * (cloud metadata), `http://localhost:5432`, or any other internal
 * host and use the run log as a read oracle.
 *
 * We resolve the hostname to its actual addresses before dialling, so
 * a public DNS name that resolves to a private address is caught too.
 * The engine additionally sends with `redirect: 'manual'` so a public
 * URL can't 3xx-bounce to an internal one after the check passes.
 */

import { lookup } from 'node:dns/promises'
import net from 'node:net'

/** True for loopback, private, link-local, CGNAT, and reserved ranges. */
export function isBlockedAddress(address: string): boolean {
  const family = net.isIP(address)
  if (family === 0) return true

  if (family === 4) {
    const parts = address.split('.').map(Number)
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true
    }
    const [a, b] = parts
    if (a === 0) return true // "this network"
    if (a === 10) return true // private
    if (a === 127) return true // loopback
    if (a === 169 && b === 254) return true // link-local incl. cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true // private
    if (a === 192 && b === 168) return true // private
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
    if (a === 192 && b === 0) return true // IETF protocol assignments
    if (a >= 224) return true // multicast + reserved + broadcast
    return false
  }

  // IPv6
  const addr = address.toLowerCase()
  if (addr === '::' || addr === '::1') return true // unspecified, loopback
  if (addr.startsWith('fc') || addr.startsWith('fd')) return true // unique-local
  if (addr.startsWith('fe80')) return true // link-local
  if (addr.startsWith('ff')) return true // multicast
  // IPv4-mapped (::ffff:a.b.c.d) — re-check the embedded v4 address.
  const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return isBlockedAddress(mapped[1])
  return false
}

/**
 * True iff the URL is safe for the server to request: http(s), a
 * hostname present, and every resolved address publicly routable.
 *
 * Fails closed — an unresolvable host or a DNS error returns false.
 */
export async function isDeliverableUrl(raw: string): Promise<boolean> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (!url.hostname) return false

  // A literal IP in the URL never reaches DNS — check it directly.
  const literal = url.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(literal)) return !isBlockedAddress(literal)

  try {
    const results = await lookup(url.hostname, { all: true })
    if (results.length === 0) return false
    return results.every((r) => !isBlockedAddress(r.address))
  } catch {
    return false
  }
}
