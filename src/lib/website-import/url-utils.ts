/**
 * URL validation, normalization, and domain-matching utilities.
 *
 * Handles the core URL work the crawler needs: normalizing URLs into a
 * canonical form, checking whether a URL belongs to the target domain,
 * and filtering out non-content pages.
 */

import type { NormalizedUrl } from './types'

/** File extensions that are never useful business content. */
const BINARY_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.svg', '.webp', '.ico',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.rar', '.7z', '.tar', '.gz',
  '.mp3', '.mp4', '.avi', '.mov', '.wmv', '.flv', '.wav', '.ogg', '.webm',
  '.css', '.js', '.json', '.xml', '.woff', '.woff2', '.ttf', '.eot',
  '.exe', '.dmg', '.apk', '.iso',
])

/** URL path patterns that indicate non-content utility pages. */
const EXCLUDED_PATH_PATTERNS = [
  /\/wp-login\.php/i,
  /\/wp-admin/i,
  /\/wp-json\//i,
  /\/wp-cron\.php/i,
  /\/xmlrpc\.php/i,
  /\/feed\/?$/i,
  /\/feeds?\//i,
  /\/rss/i,
  /\/atom/i,
  /\/tag\//i,
  /\/category\//i,
  /\/author\//i,
  /\/archive\//i,
  /\/search/i,
  /\?s=/i,
  /\/cart/i,
  /\/checkout/i,
  /\/basket/i,
  /\/my-account/i,
  /\/login/i,
  /\/signin/i,
  /\/signup/i,
  /\/register/i,
  /\/admin/i,
  /\/dashboard/i,
  /\/privacy/i,
  /\/cookie/i,
  /\/terms/i,
  /\/legal/i,
  /\/disclaimer/i,
  /\/sitemap/i,
  /\/unsubscribe/i,
  /\/track/i,
  /\/pixel/i,
  /\/embed/i,
  /\/print\//i,
  /\/share\//i,
  /\/redirect/i,
  /\/404/i,
  /\/500/i,
  /\/error/i,
]

/**
 * Parse and validate a URL string. Returns null if the input is not a valid URL.
 */
export function parseUrl(input: string): URL | null {
  try {
    const trimmed = input.trim()
    if (!trimmed) return null
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(withProtocol)
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Normalize a URL into a canonical form for deduplication.
 * Strips trailing slashes, fragments, common tracking params, and lowercases.
 */
export function normalizeUrl(raw: string): string {
  const url = parseUrl(raw)
  if (!url) return raw

  url.hash = ''
  url.hostname = url.hostname.toLowerCase()
  url.protocol = url.protocol.toLowerCase()

  // Remove common tracking parameters that don't change content.
  const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ref']
  for (const param of TRACKING_PARAMS) {
    url.searchParams.delete(param)
  }

  // Remove trailing slash except for root.
  let path = url.pathname
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1)
  }
  url.pathname = path

  return url.href
}

/**
 * Validate and normalize the user-provided website URL.
 */
export function validateWebsiteUrl(input: string): NormalizedUrl {
  const url = parseUrl(input)
  if (!url) {
    throw new Error('Invalid URL format')
  }

  const hostname = url.hostname.toLowerCase()
  const normalized = normalizeUrl(url.href)
  const isHttps = url.protocol === 'https:'

  return {
    original: input.trim(),
    normalized,
    hostname,
    isHttps,
    redirectTarget: null,
  }
}

/**
 * Check whether a URL belongs to the same domain (or a subdomain) as the target.
 * Prevents crawling external links.
 */
export function isSameDomain(targetHostname: string, urlHostname: string): boolean {
  const target = targetHostname.toLowerCase().replace(/^www\./, '')
  const url = urlHostname.toLowerCase().replace(/^www\./, '')
  return url === target || url.endsWith(`.${target}`)
}

/**
 * Check whether a URL points to a binary file (not HTML content).
 */
export function isBinaryUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    const ext = parsed.pathname.match(/\.[^.]+$/)?.[0]?.toLowerCase()
    return ext ? BINARY_EXTENSIONS.has(ext) : false
  } catch {
    return false
  }
}

/**
 * Check whether a URL is likely a non-content utility page.
 */
export function isUtilityPage(url: string): boolean {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname + parsed.search
    return EXCLUDED_PATH_PATTERNS.some((pattern) => pattern.test(path))
  } catch {
    return false
  }
}

/**
 * Determine if a URL should be crawled based on domain, file type, and path.
 */
export function shouldCrawlUrl(baseUrl: string, candidateUrl: string): boolean {
  try {
    const base = new URL(baseUrl)
    const candidate = new URL(candidateUrl)

    if (!isSameDomain(base.hostname, candidate.hostname)) return false
    if (isBinaryUrl(candidateUrl)) return false
    if (isUtilityPage(candidateUrl)) return false

    // Only crawl http(s) links.
    if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') return false

    return true
  } catch {
    return false
  }
}

/**
 * Resolve a potentially relative URL against a base URL.
 */
export function resolveUrl(base: string, relative: string): string | null {
  try {
    const resolved = new URL(relative, base)
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null
    return resolved.href
  } catch {
    return null
  }
}

/**
 * Generate a simple hash of content for duplicate detection.
 * Uses a fast string hash rather than crypto to avoid importing node:crypto
 * in edge-incompatible contexts.
 */
export function hashContent(content: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim().toLowerCase()
  let hash = 0
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized.charCodeAt(i)
    hash = ((hash << 5) - hash + char) | 0
  }
  return hash.toString(36)
}
