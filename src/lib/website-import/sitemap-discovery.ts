/**
 * Sitemap discovery and parsing.
 *
 * Checks common sitemap locations, parses the XML, and returns discovered
 * page URLs. Falls back gracefully if no sitemap is found.
 */

import * as cheerio from 'cheerio'
import { fetchPage } from './fetcher'

const SITEMAP_LOCATIONS = [
  '/sitemap.xml',
  '/sitemap_index.xml',
  '/sitemap-index.xml',
  '/sitemap1.xml',
  '/wp-sitemap.xml',
  '/sitemap/',
]

/**
 * Attempt to find and parse a sitemap for the given domain.
 * Returns discovered URLs or an empty array if none found.
 */
export async function discoverSitemap(baseUrl: string): Promise<string[]> {
  const parsed = new URL(baseUrl)
  const base = `${parsed.protocol}//${parsed.hostname}`

  for (const location of SITEMAP_LOCATIONS) {
    try {
      const sitemapUrl = `${base}${location}`
      const result = await fetchPage(sitemapUrl, { timeoutMs: 10_000 })

      if (!result.body.includes('<')) continue

      const urls = await parseSitemap(result.body, base)
      if (urls.length > 0) return urls
    } catch {
      continue
    }
  }

  // Also check the robots.txt for a Sitemap: directive.
  try {
    const robotsUrl = `${base}/robots.txt`
    const result = await fetchPage(robotsUrl, { timeoutMs: 5_000 })
    const match = result.body.match(/Sitemap:\s*(.+)/i)
    if (match?.[1]) {
      const sitemapUrl = match[1].trim()
      const sitemapResult = await fetchPage(sitemapUrl, { timeoutMs: 10_000 })
      return await parseSitemap(sitemapResult.body, base)
    }
  } catch {
    // Ignore robots.txt failures.
  }

  return []
}

/**
 * Parse a sitemap XML document. Handles both regular sitemaps and
 * sitemap indexes (which reference other sitemaps).
 */
async function parseSitemap(xml: string, base: string): Promise<string[]> {
  const urls: string[] = []

  // Check if this is a sitemap index.
  if (xml.includes('<sitemapindex') || xml.includes('<sitemap>')) {
    const sitemapMatches = xml.matchAll(/<loc>\s*(.*?)\s*<\/loc>/gi)
    for (const match of sitemapMatches) {
      const sitemapUrl = match[1].trim()
      if (sitemapUrl) {
        urls.push(sitemapUrl)
      }
    }
    // If we found sitemap references, try to fetch each one.
    if (urls.length > 0 && urls[0].includes('.xml')) {
      return parseSitemapIndex(urls, base)
    }
  }

  // Regular sitemap with <url><loc> entries.
  const urlMatches = xml.matchAll(/<loc>\s*(.*?)\s*<\/loc>/gi)
  for (const match of urlMatches) {
    const url = match[1].trim()
    if (url && url.startsWith('http')) {
      urls.push(url)
    }
  }

  return urls
}

/**
 * Fetch and parse a sitemap index that references multiple sitemaps.
 */
async function parseSitemapIndex(sitemapUrls: string[], base: string): Promise<string[]> {
  const allUrls: string[] = []

  for (const sitemapUrl of sitemapUrls.slice(0, 10)) {
    try {
      if (!sitemapUrl.startsWith('http')) continue
      const result = await fetchPage(sitemapUrl, { timeoutMs: 10_000 })
      const urls = await parseSitemap(result.body, base)
      allUrls.push(...urls)
    } catch {
      continue
    }
  }

  return allUrls
}

/**
 * Extract internal links from an HTML page for crawling.
 * Used when no sitemap is available.
 */
export function extractLinksFromHtml(html: string, baseUrl: string, targetHostname: string): string[] {
  const $ = cheerio.load(html)
  const links = new Set<string>()

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')
    if (!href) return

    // Skip anchors, javascript, mailto, tel.
    if (href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) {
      return
    }

    try {
      const resolved = new URL(href, baseUrl)
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return

      const hostname = resolved.hostname.toLowerCase().replace(/^www\./, '')
      const target = targetHostname.toLowerCase().replace(/^www\./, '')

      if (hostname === target || hostname.endsWith(`.${target}`)) {
        // Normalize the URL.
        resolved.hash = ''
        const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid']
        for (const param of TRACKING_PARAMS) {
          resolved.searchParams.delete(param)
        }
        let path = resolved.pathname
        if (path.length > 1 && path.endsWith('/')) {
          path = path.slice(0, -1)
        }
        resolved.pathname = path
        links.add(resolved.href)
      }
    } catch {
      // Invalid URL, skip.
    }
  })

  return Array.from(links)
}
