/**
 * HTTP fetcher with rate limiting, retries, and timeout handling.
 *
 * Shared across the crawler for all HTTP requests. Enforces concurrency
 * limits, per-domain delays, and graceful error classification.
 */

import type { ImportErrorCode } from './types'
import { WebsiteImportError } from './types'

const DEFAULT_TIMEOUT_MS = 15_000
const MAX_RETRIES = 2
const RETRY_BASE_DELAY_MS = 1_000
const REQUEST_DELAY_MS = 250

const USER_AGENT = 'EstateCall-WebsiteImporter/1.0 (+https://estatecall.ai)'

/** Track per-domain last-request time for polite delays. */
const domainLastRequest = new Map<string, number>()

/** Active request count for concurrency limiting. */
let activeRequests = 0
const MAX_CONCURRENT = 5

/** Wait for a concurrency slot. */
async function acquireSlot(): Promise<void> {
  while (activeRequests >= MAX_CONCURRENT) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  activeRequests++
}

function releaseSlot(): void {
  activeRequests = Math.max(0, activeRequests - 1)
}

/** Respect per-domain rate limits. */
async function enforceDelay(hostname: string): Promise<void> {
  const last = domainLastRequest.get(hostname) || 0
  const elapsed = Date.now() - last
  if (elapsed < REQUEST_DELAY_MS) {
    await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS - elapsed))
  }
  domainLastRequest.set(hostname, Date.now())
}

/** Classify fetch errors into user-meaningful codes. */
function classifyError(err: unknown, url: string): WebsiteImportError {
  const message = err instanceof Error ? err.message : String(err)

  if (message.includes('ENOTFOUND') || message.includes('getaddrinfo')) {
    return new WebsiteImportError(`Could not resolve ${url}`, { code: 'dns_failure' })
  }
  if (message.includes('CERT_') || message.includes('SSL')) {
    return new WebsiteImportError(`SSL certificate error for ${url}`, { code: 'ssl_error' })
  }
  if (message.includes('ETIMEDOUT') || message.includes('timeout')) {
    return new WebsiteImportError(`Request timed out for ${url}`, { code: 'timeout' })
  }
  if (message.includes('ECONNREFUSED') || message.includes('ECONNRESET')) {
    return new WebsiteImportError(`Could not connect to ${url}`, { code: 'unreachable' })
  }

  return new WebsiteImportError(`Failed to fetch ${url}: ${message}`, { code: 'internal_error' })
}

export interface FetchResult {
  url: string
  finalUrl: string
  status: number
  contentType: string
  body: string
  redirected: boolean
}

/**
 * Fetch a single page with retries, timeout, and rate limiting.
 * Returns the final URL (after redirects) and the HTML body.
 */
export async function fetchPage(url: string, options: { timeoutMs?: number } = {}): Promise<FetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  await acquireSlot()
  try {
    const parsed = new URL(url)
    await enforceDelay(parsed.hostname)

    let lastError: Error | null = null

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1)
        await new Promise((resolve) => setTimeout(resolve, delay))
      }

      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)

        const response = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Accept-Encoding': 'identity',
          },
          redirect: 'follow',
        })

        clearTimeout(timer)

        if (response.status === 429) {
          throw new WebsiteImportError(`Rate limited by ${url}`, { code: 'rate_limited' })
        }

        if (response.status >= 400) {
          if (attempt < MAX_RETRIES && response.status >= 500) {
            continue
          }
          throw new WebsiteImportError(`HTTP ${response.status} for ${url}`, {
            code: response.status === 403 ? 'blocked_by_robots' : 'unreachable',
          })
        }

        const contentType = response.headers.get('content-type') || 'text/html'

        // Only process HTML responses (be lenient with charset parameters).
        const isHtml = contentType.includes('text/html') ||
                      contentType.includes('application/xhtml+xml') ||
                      contentType.includes('application/xml') ||
                      !contentType // If no content type, assume HTML

        if (!isHtml) {
          console.warn(`[website-import] Skipping non-HTML content type: ${contentType} for ${url}`)
          throw new WebsiteImportError(`Non-HTML content type: ${contentType}`, { code: 'no_content' })
        }

        const body = await response.text()
        if (!body || body.length < 50) {
          console.warn(`[website-import] Response too short (${body.length} chars) for ${url}`)
          throw new WebsiteImportError(`Empty or too-short response (${body.length} chars)`, { code: 'no_content' })
        }

        return {
          url,
          finalUrl: response.url || url,
          status: response.status,
          contentType,
          body,
          redirected: response.redirected || (response.url !== url),
        }
      } catch (err) {
        if (err instanceof WebsiteImportError) {
          if (err.code === 'rate_limited') {
            if (attempt < MAX_RETRIES) {
              await new Promise((resolve) => setTimeout(resolve, 5000))
              continue
            }
            throw err
          }
          throw err
        }
        lastError = err instanceof Error ? err : new Error(String(err))
        if (attempt === MAX_RETRIES) break
      }
    }

    throw classifyError(lastError, url)
  } finally {
    releaseSlot()
  }
}

/**
 * Fetch the robots.txt for a domain and parse disallowed paths.
 * Returns an empty list on any failure (robots.txt is best-effort).
 */
export async function fetchRobotsTxt(baseUrl: string): Promise<string[]> {
  try {
    const parsed = new URL(baseUrl)
    const robotsUrl = `${parsed.protocol}//${parsed.hostname}/robots.txt`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5_000)

    const response = await fetch(robotsUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    })

    clearTimeout(timer)

    if (!response.ok) return []

    const text = await response.text()
    const disallowed: string[] = []
    let isRelevantSection = false

    for (const line of text.split('\n')) {
      const trimmed = line.trim().toLowerCase()
      if (trimmed.startsWith('user-agent:')) {
        isRelevantSection = trimmed.includes('*')
      } else if (isRelevantSection && trimmed.startsWith('disallow:')) {
        const path = line.trim().slice(9).trim()
        if (path && path !== '/') {
          disallowed.push(path)
        }
      }
    }

    return disallowed
  } catch {
    return []
  }
}
