import { extractLinks } from './extract'
import { WebsiteImportFetcher, isHtmlContentType, isXmlContentType } from './fetch'
import { loadRobotsPolicy } from './robots'
import type { DiscoveryResult, DiscoveredPage } from './types'
import {
  canonicalizeCrawlUrl,
  isLikelyContentPage,
  normalizeWebsiteUrl,
  rootFromUrl,
  sameWebsiteDomain,
  websiteImportConcurrency,
  websiteImportMaxPages,
  WebsiteImportError,
} from './url'

const SITEMAP_CANDIDATES = ['/sitemap.xml', '/sitemap_index.xml', '/sitemap-index.xml', '/wp-sitemap.xml']

export async function discoverWebsite(inputUrl: string): Promise<DiscoveryResult> {
  const normalizedInput = normalizeWebsiteUrl(inputUrl)
  const fetcher = new WebsiteImportFetcher()
  const homepage = await fetcher.fetchText(normalizedInput, { maxBytes: 2_500_000 })

  if (!homepage.ok) {
    throw new WebsiteImportError(`The website returned HTTP ${homepage.status} for the homepage.`)
  }
  if (!isHtmlContentType(homepage.contentType)) {
    throw new WebsiteImportError('The website homepage is not a public HTML page.')
  }

  const rootUrl = rootFromUrl(homepage.url)
  const robots = await loadRobotsPolicy(rootUrl, fetcher)
  if (!robots.isAllowed(homepage.url)) {
    throw new WebsiteImportError('The website robots.txt policy does not allow this page to be crawled.')
  }

  const sitemapResult = await discoverFromSitemaps(rootUrl, robots.sitemaps, robots.isAllowed, fetcher)
  const maxPages = websiteImportMaxPages()
  let pages: DiscoveredPage[]
  let sitemapUrl: string | null = null

  if (sitemapResult.pages.length > 0) {
    sitemapUrl = sitemapResult.sitemapUrl
    // Sitemaps often list years of blog posts before the active inventory.
    // Rank likely property/detail URLs before applying the page budget.
    pages = prioritizeHomepage(homepage.url, prioritizeContentPages(sitemapResult.pages)).slice(0, maxPages)
  } else {
    pages = await crawlInternalLinks(homepage.url, rootUrl, homepage.text, robots.isAllowed, fetcher, maxPages)
  }

  if (pages.length === 0) {
    pages = [{ url: canonicalizeCrawlUrl(homepage.url), source: 'homepage' }]
  }

  return {
    inputUrl,
    normalizedUrl: canonicalizeCrawlUrl(homepage.url),
    rootUrl,
    rootHostname: new URL(rootUrl).hostname,
    sitemapUrl,
    pages,
    redirected: homepage.redirected,
  }
}

async function discoverFromSitemaps(
  rootUrl: string,
  robotsSitemaps: string[],
  isAllowed: (url: string) => boolean,
  fetcher: WebsiteImportFetcher
): Promise<{ sitemapUrl: string | null; pages: DiscoveredPage[] }> {
  const sitemapUrls = uniqueUrls([
    ...robotsSitemaps,
    ...SITEMAP_CANDIDATES.map((path) => new URL(path, rootUrl).toString()),
  ])
  const visitedSitemaps = new Set<string>()
  const pages: DiscoveredPage[] = []
  const importBudget = websiteImportMaxPages()
  const candidateBudget = Math.min(Math.max(importBudget * 12, 1_500), 10_000)
  const perSitemapBudget = Math.min(Math.max(importBudget * 2, 500), 2_000)
  let firstSuccessfulSitemap: string | null = null

  async function visitSitemap(sitemapUrl: string, depth: number) {
    if (depth > 3 || visitedSitemaps.size >= 30) return
    let normalized: string
    try {
      normalized = canonicalizeCrawlUrl(sitemapUrl, rootUrl)
    } catch {
      return
    }
    if (visitedSitemaps.has(normalized) || !sameWebsiteDomain(normalized, rootUrl)) return
    visitedSitemaps.add(normalized)

    let response
    try {
      response = await fetcher.fetchText(normalized, {
        rootUrl,
        accept: 'application/xml,text/xml,text/plain,*/*;q=0.5',
        maxBytes: 2_500_000,
      })
    } catch {
      return
    }
    if (!response.ok || !isXmlContentType(response.contentType)) return
    if (!firstSuccessfulSitemap) firstSuccessfulSitemap = response.url

    const locs = extractSitemapLocs(response.text)
    const childSitemaps = locs.filter((loc) => /sitemap/i.test(new URL(loc).pathname) && /\.xml(\.gz)?$/i.test(new URL(loc).pathname))
    for (const child of childSitemaps) await visitSitemap(child, depth + 1)

    let addedFromThisSitemap = 0
    for (const loc of locs) {
      if (pages.length >= candidateBudget || addedFromThisSitemap >= perSitemapBudget) break
      if (!sameWebsiteDomain(loc, rootUrl) || !isLikelyContentPage(loc) || !isAllowed(loc)) continue
      pages.push({ url: canonicalizeCrawlUrl(loc), source: 'sitemap' })
      addedFromThisSitemap += 1
    }
  }

  for (const sitemapUrl of sitemapUrls) {
    if (pages.length >= candidateBudget) break
    await visitSitemap(sitemapUrl, 0)
  }

  return { sitemapUrl: firstSuccessfulSitemap, pages: dedupePages(pages) }
}

async function crawlInternalLinks(
  homepageUrl: string,
  rootUrl: string,
  homepageHtml: string,
  isAllowed: (url: string) => boolean,
  fetcher: WebsiteImportFetcher,
  maxPages: number
): Promise<DiscoveredPage[]> {
  const startUrl = canonicalizeCrawlUrl(homepageUrl)
  const discovered = new Map<string, DiscoveredPage>()
  const queued = new Set<string>([startUrl])
  const visited = new Set<string>()
  const queue: string[] = [startUrl]

  discovered.set(startUrl, { url: startUrl, source: 'homepage' })
  for (const link of extractLinks(homepageHtml, startUrl, rootUrl)) {
    enqueue(link)
  }

  async function visit(url: string) {
    if (visited.has(url) || discovered.size >= maxPages) return
    visited.add(url)

    let response
    try {
      response = url === startUrl ? { ok: true, contentType: 'text/html', text: homepageHtml, url: startUrl } : await fetcher.fetchText(url, { rootUrl })
    } catch {
      return
    }
    if (!response.ok || !isHtmlContentType(response.contentType)) return

    for (const link of extractLinks(response.text, response.url, rootUrl)) {
      enqueue(link)
      if (discovered.size >= maxPages) break
    }
  }

  function enqueue(rawUrl: string) {
    if (discovered.size >= maxPages) return
    let url: string
    try {
      url = canonicalizeCrawlUrl(rawUrl, rootUrl)
    } catch {
      return
    }
    if (queued.has(url) || visited.has(url)) return
    if (!sameWebsiteDomain(url, rootUrl) || !isLikelyContentPage(url) || !isAllowed(url)) return
    queued.add(url)
    discovered.set(url, { url, source: 'crawl' })
    queue.push(url)
  }

  const concurrency = websiteImportConcurrency()
  const workers = Array.from({ length: concurrency }, async () => {
    while (queue.length > 0 && discovered.size <= maxPages) {
      const next = queue.shift()
      if (!next) break
      await visit(next)
    }
  })
  await Promise.all(workers)

  return dedupePages(Array.from(discovered.values())).slice(0, maxPages)
}

function extractSitemapLocs(xml: string): string[] {
  const locs: string[] = []
  const regex = /<loc[^>]*>([\s\S]*?)<\/loc>/gi
  let match: RegExpExecArray | null
  while ((match = regex.exec(xml)) !== null) {
    const raw = decodeXml(match[1].trim())
    try {
      locs.push(canonicalizeCrawlUrl(raw))
    } catch {
      // Ignore non-URL loc values.
    }
  }
  return uniqueUrls(locs)
}

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function prioritizeContentPages(pages: DiscoveredPage[]): DiscoveredPage[] {
  const score = (page: DiscoveredPage) => {
    const path = decodeURIComponent(new URL(page.url).pathname).toLocaleLowerCase()
    let value = 0
    if (/\b(property|properties|listing|listings|real-estate|homes?|apartments?|condos?|villas?|for-sale|for-rent|rentals?|mls|idx)\b/.test(path.replace(/\//g, ' '))) value += 100
    if (/\b(sale|rent|buy|residential|commercial|land)\b/.test(path.replace(/\//g, ' '))) value += 35
    if (/\d{3,}/.test(path)) value += 10
    if (/\b(blog|news|article|insights?|author|tag|category|archive)\b/.test(path.replace(/\//g, ' '))) value -= 100
    return value
  }

  return pages
    .map((page, index) => ({ page, index, score: score(page) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ page }) => page)
}

function prioritizeHomepage(homepageUrl: string, pages: DiscoveredPage[]): DiscoveredPage[] {
  const normalizedHomepage = canonicalizeCrawlUrl(homepageUrl)
  return dedupePages([{ url: normalizedHomepage, source: 'homepage' }, ...pages])
}

function dedupePages(pages: DiscoveredPage[]): DiscoveredPage[] {
  const seen = new Set<string>()
  const result: DiscoveredPage[] = []
  for (const page of pages) {
    const url = canonicalizeCrawlUrl(page.url)
    if (seen.has(url)) continue
    seen.add(url)
    result.push({ ...page, url })
  }
  return result
}

function uniqueUrls(urls: string[]): string[] {
  return Array.from(new Set(urls))
}
