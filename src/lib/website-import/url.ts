import { lookup } from 'node:dns/promises'
import net from 'node:net'

const DEFAULT_MAX_PAGES = 250
const HARD_MAX_PAGES = 500

const IGNORED_PATH_PARTS = [
  'wp-admin',
  'wp-login',
  'admin',
  'login',
  'logout',
  'signin',
  'signup',
  'register',
  'account',
  'my-account',
  'cart',
  'basket',
  'checkout',
  'search',
  'feed',
  'rss',
  'atom',
  'tag',
  'tags',
  'category',
  'author',
  'privacy',
  'privacy-policy',
  'cookie',
  'cookies',
  'terms',
  'terms-of-service',
  'legal',
  'sitemap',
  'xmlrpc',
  'wp-json',
]

const IGNORED_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.pdf',
  '.zip',
  '.rar',
  '.7z',
  '.gz',
  '.mp3',
  '.mp4',
  '.mov',
  '.avi',
  '.wmv',
  '.webm',
  '.css',
  '.js',
  '.json',
  '.xml',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
]

export class WebsiteImportError extends Error {
  userMessage: string

  constructor(userMessage: string, details?: string) {
    super(details || userMessage)
    this.name = 'WebsiteImportError'
    this.userMessage = userMessage
  }
}

export function websiteImportMaxPages(): number {
  const configured = Number(process.env.WEBSITE_IMPORT_MAX_PAGES)
  if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_MAX_PAGES
  return Math.min(Math.max(Math.floor(configured), 1), HARD_MAX_PAGES)
}

export function websiteImportConcurrency(): number {
  const configured = Number(process.env.WEBSITE_IMPORT_CONCURRENCY)
  if (!Number.isFinite(configured) || configured <= 0) return 4
  return Math.min(Math.max(Math.floor(configured), 1), 8)
}

export function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^www\./, '')
}

export function sameWebsiteDomain(candidate: string | URL, root: string | URL): boolean {
  const candidateUrl = typeof candidate === 'string' ? new URL(candidate) : candidate
  const rootUrl = typeof root === 'string' ? new URL(root) : root
  const candidateHostname = normalizeHostname(candidateUrl.hostname)
  const rootHostname = normalizeHostname(rootUrl.hostname)

  // Realtor sites commonly keep property details on listings.example.com.
  // Treat child subdomains as part of a root-domain import, but never accept a
  // lookalike hostname such as evil-example.com.
  return candidateHostname === rootHostname || candidateHostname.endsWith(`.${rootHostname}`)
}

export function normalizeWebsiteUrl(input: string): string {
  const raw = String(input || '').trim()
  if (!raw) throw new WebsiteImportError('Enter a website URL to import.')

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withProtocol)
  } catch {
    throw new WebsiteImportError('Enter a valid website URL, for example https://example.com.')
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new WebsiteImportError('Only public HTTP and HTTPS websites can be imported.')
  }

  url.username = ''
  url.password = ''
  url.hash = ''
  stripTrackingQuery(url)

  if (url.pathname === '') url.pathname = '/'
  return canonicalizeCrawlUrl(url.toString())
}

export function rootFromUrl(url: string | URL): string {
  const parsed = typeof url === 'string' ? new URL(url) : new URL(url.toString())
  parsed.pathname = '/'
  parsed.search = ''
  parsed.hash = ''
  parsed.username = ''
  parsed.password = ''
  return parsed.toString()
}

export function canonicalizeCrawlUrl(input: string, base?: string | URL): string {
  const url = base ? new URL(input, base) : new URL(input)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported URL protocol')

  url.username = ''
  url.password = ''
  url.hash = ''
  stripTrackingQuery(url)

  // Most filters/calendars should collapse to their canonical path, but many
  // MLS/IDX sites identify a listing only with ?property_id=… or ?mls=… . The
  // old blanket `url.search = ''` turned every detail page into the same URL
  // and silently imported at most one property.
  retainContentIdentityQuery(url)

  url.hostname = url.hostname.toLowerCase()
  url.pathname = normalizePathname(url.pathname)
  return url.toString()
}

export function normalizePathname(pathname: string): string {
  let path = decodePathSafely(pathname || '/')
  path = path.replace(/\/+/g, '/')
  if (!path.startsWith('/')) path = `/${path}`
  if (path.length > 1) path = path.replace(/\/+$/, '')
  return encodeURI(path).replace(/[?#]/g, '')
}

function decodePathSafely(pathname: string): string {
  try {
    return decodeURI(pathname)
  } catch {
    return pathname
  }
}

function stripTrackingQuery(url: URL) {
  const dropPrefixes = ['utm_']
  const dropExact = new Set(['fbclid', 'gclid', 'msclkid', 'mc_cid', 'mc_eid', 'igshid', 'ref'])
  for (const key of Array.from(url.searchParams.keys())) {
    const lower = key.toLowerCase()
    if (dropExact.has(lower) || dropPrefixes.some((prefix) => lower.startsWith(prefix))) {
      url.searchParams.delete(key)
    }
  }
}

const CONTENT_IDENTITY_QUERY_KEYS = new Set([
  'id',
  'lid',
  'listing',
  'listingid',
  'listing_id',
  'mls',
  'mlsid',
  'mls_id',
  'p',
  'pid',
  'property',
  'propertyid',
  'property_id',
  'slug',
])

/** Retain only parameters that identify a content record, not search filters. */
export function retainContentIdentityQuery(url: URL): void {
  for (const key of Array.from(url.searchParams.keys())) {
    if (!CONTENT_IDENTITY_QUERY_KEYS.has(key.toLocaleLowerCase())) {
      url.searchParams.delete(key)
    }
  }
  url.searchParams.sort()
}

export function isLikelyContentPage(input: string): boolean {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return false
  }

  const pathname = decodePathSafely(url.pathname).toLowerCase().replace(/\/+$/, '') || '/'
  if (pathname === '/') return true

  const fileExtension = pathname.includes('.') ? pathname.slice(pathname.lastIndexOf('.')) : ''
  if (fileExtension && IGNORED_EXTENSIONS.includes(fileExtension)) return false

  const parts = pathname.split('/').filter(Boolean)
  if (parts.some((part) => IGNORED_PATH_PARTS.includes(part))) return false
  if (parts.some((part) => part.startsWith('page') && /^page\d*$/.test(part))) return false

  return true
}

export async function assertPublicHttpUrl(input: string): Promise<void> {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new WebsiteImportError('The website URL is invalid.')
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new WebsiteImportError('Only public HTTP and HTTPS websites can be imported.')
  }

  const hostname = url.hostname.toLowerCase()
  if (isBlockedHostname(hostname)) {
    throw new WebsiteImportError('This website address cannot be crawled for security reasons.')
  }

  const directIpFamily = net.isIP(hostname)
  if (directIpFamily !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new WebsiteImportError('Private or local network addresses cannot be imported.')
    }
    return
  }

  try {
    const records = await lookup(hostname, { all: true, verbatim: true })
    if (records.length === 0 || records.some((record) => isPrivateOrReservedIp(record.address))) {
      throw new WebsiteImportError('This website resolves to a private or unsupported network address.')
    }
  } catch (error) {
    if (error instanceof WebsiteImportError) throw error
    throw new WebsiteImportError('The website host could not be resolved. Check the URL and try again.')
  }
}

function isBlockedHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.invalid') ||
    hostname.endsWith('.test') ||
    hostname.endsWith('.example') ||
    hostname === 'metadata.google.internal'
  )
}

function isPrivateOrReservedIp(address: string): boolean {
  const family = net.isIP(address)
  if (family === 4) return isPrivateOrReservedIpv4(address)
  if (family === 6) return isPrivateOrReservedIpv6(address)
  return true
}

const BLOCKED_IPV4_CIDRS: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]

const BLOCKED_IPV4_RANGES = BLOCKED_IPV4_CIDRS.map(([base, prefix]) => ({
  base: ipv4ToInteger(base),
  prefix,
}))

function isPrivateOrReservedIpv4(address: string): boolean {
  const value = ipv4ToInteger(address)
  if (value === null) return true
  return BLOCKED_IPV4_RANGES.some((range) => range.base !== null && ipv4MatchesCidr(value, range.base, range.prefix))
}

function ipv4ToInteger(address: string): number | null {
  const octets = address.split('.').map((part) => Number(part))
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null
  return (((octets[0] * 256 + octets[1]) * 256 + octets[2]) * 256 + octets[3]) >>> 0
}

function ipv4MatchesCidr(address: number, base: number, prefix: number): boolean {
  const mask = prefix <= 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return ((address & mask) >>> 0) === ((base & mask) >>> 0)
}

function isPrivateOrReservedIpv6(address: string): boolean {
  const lower = address.toLowerCase()
  if (lower === '::' || lower === '::1') return true
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true
  if (/^fe[89ab]/.test(lower)) return true
  if (lower.startsWith('2001:db8')) return true
  if (lower.startsWith('::ffff:')) {
    const ipv4 = lower.split('::ffff:')[1]
    return isPrivateOrReservedIpv4(ipv4)
  }
  return false
}

export function sanitizeCrawlerError(error: unknown): string {
  if (error instanceof WebsiteImportError) return error.userMessage
  if (error instanceof Error && error.message) {
    if (/aborted|timeout/i.test(error.message)) return 'The website took too long to respond.'
    if (/fetch failed|network/i.test(error.message)) return 'The website could not be reached.'
    return error.message.slice(0, 240)
  }
  return 'The import failed unexpectedly.'
}
