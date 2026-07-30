import * as cheerio from 'cheerio'
import type { CheerioAPI } from 'cheerio'
import type { ExtractedPageContent } from './types'
import { canonicalizeCrawlUrl, isLikelyContentPage, sameWebsiteDomain } from './url'

const REMOVE_SELECTORS = [
  'script',
  'style',
  'noscript',
  'svg',
  'canvas',
  'iframe',
  'template',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'nav',
  'header',
  'footer',
  'aside',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="complementary"]',
  '[aria-label*="cookie" i]',
  '[class*="cookie" i]',
  '[id*="cookie" i]',
  '[class*="banner" i]',
  '[class*="popup" i]',
  '[class*="modal" i]',
  '[class*="newsletter" i]',
  '[class*="subscribe" i]',
  '[class*="breadcrumb" i]',
  '[class*="social" i]',
  '[class*="share" i]',
  '[class*="advert" i]',
  '[class*=" ads" i]',
  '[id*="advert" i]',
  '[id*="sidebar" i]',
  '[class*="sidebar" i]',
  '[class*="menu" i]',
  '[id*="menu" i]',
  '[class*="navbar" i]',
  '[id*="navbar" i]',
]

const TEXT_SELECTORS = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,address,figcaption,td,th'
const CONTENT_CANDIDATES = [
  'main',
  'article',
  '[role="main"]',
  '.entry-content',
  '.post-content',
  '.page-content',
  '.site-content',
  '.content',
  '#content',
  '.container',
]

export function extractLinks(html: string, baseUrl: string, rootUrl: string): string[] {
  const $ = cheerio.load(html)
  const links = new Set<string>()

  $('a[href]').each((_, element) => {
    const href = $(element).attr('href')
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return

    try {
      const normalized = canonicalizeCrawlUrl(href, baseUrl)
      if (sameWebsiteDomain(normalized, rootUrl) && isLikelyContentPage(normalized)) {
        links.add(normalized)
      }
    } catch {
      // Ignore malformed links.
    }
  })

  return Array.from(links)
}

export function extractCleanContent(html: string, pageUrl: string): ExtractedPageContent {
  const $ = cheerio.load(html)
  removeNoise($)

  const title = cleanInlineText(
    $('meta[property="og:title"]').attr('content') ||
      $('meta[name="twitter:title"]').attr('content') ||
      $('title').first().text() ||
      $('h1').first().text() ||
      titleFromUrl(pageUrl)
  )
  const description = cleanInlineText(
    $('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || ''
  )
  const canonicalUrl = canonicalFromHtml($, pageUrl)
  const headings = uniqueStrings(
    $('h1,h2,h3')
      .map((_, element) => cleanInlineText($(element).text()))
      .get()
      .filter(Boolean)
  ).slice(0, 30)

  const root = chooseContentRoot($)
  const lines = collectTextLines($, root)
  const text = normalizeExtractedText(lines.join('\n'))
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0

  return {
    url: pageUrl,
    title: title || titleFromUrl(pageUrl),
    description: description || null,
    canonicalUrl,
    headings,
    text,
    wordCount: words,
    metadata: {
      title,
      description: description || null,
      canonicalUrl,
      headings,
      wordCount: words,
    },
  }
}

function removeNoise($: CheerioAPI) {
  const protectedTags = new Set(['html', 'body', 'main', 'article'])
  for (const selector of REMOVE_SELECTORS) {
    $(selector).each((_, element) => {
      const tagName = 'tagName' in element ? String(element.tagName).toLowerCase() : ''
      if (protectedTags.has(tagName)) return
      $(element).remove()
    })
  }

  // Remove elements dominated by links; these are usually residual menus/cards.
  $('body *').each((_, element) => {
    const tagName = 'tagName' in element ? String(element.tagName).toLowerCase() : ''
    if (protectedTags.has(tagName)) return
    const node = $(element)
    const textLength = cleanInlineText(node.text()).length
    if (textLength < 120) return
    const linkTextLength = cleanInlineText(node.find('a').text()).length
    if (linkTextLength > 0 && linkTextLength / Math.max(textLength, 1) > 0.75) node.remove()
  })
}

function chooseContentRoot($: CheerioAPI) {
  let best: cheerio.Cheerio<any> = $('body').first()
  let bestScore = scoreElement($, best.get(0))

  for (const selector of CONTENT_CANDIDATES) {
    $(selector).each((_, element) => {
      const score = scoreElement($, element)
      if (score > bestScore) {
        best = $(element)
        bestScore = score
      }
    })
  }

  return best
}

function scoreElement($: CheerioAPI, element: Parameters<CheerioAPI>[0] | undefined): number {
  if (!element) return 0
  const node = $(element)
  const text = cleanInlineText(node.text())
  const linkText = cleanInlineText(node.find('a').text())
  const headings = node.find('h1,h2,h3').length
  const paragraphs = node.find('p,li').length
  return text.length - linkText.length * 0.7 + headings * 80 + paragraphs * 25
}

function collectTextLines($: CheerioAPI, root: cheerio.Cheerio<any>): string[] {
  const lines: string[] = []
  const seen = new Set<string>()

  root.find(TEXT_SELECTORS).each((_, element) => {
    const tag = element.tagName.toLowerCase()
    let text = cleanInlineText($(element).text())
    if (!text || text.length < 2) return

    // Skip duplicated micro-copy from buttons/cards.
    if (text.length < 30 && /^(read more|learn more|contact us|view more|submit|next|previous)$/i.test(text)) return

    if (tag === 'li') text = `- ${text}`
    const normalized = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (!normalized || seen.has(normalized)) return
    seen.add(normalized)
    lines.push(text)
  })

  if (lines.length === 0) {
    const fallback = cleanMultilineText(root.text())
    for (const line of fallback.split('\n')) {
      const normalized = line.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized)
        lines.push(line)
      }
    }
  }

  return lines
}

function canonicalFromHtml($: CheerioAPI, pageUrl: string): string | null {
  const href = $('link[rel="canonical"]').attr('href') || $('meta[property="og:url"]').attr('content') || ''
  if (!href) return null
  try {
    return canonicalizeCrawlUrl(href, pageUrl)
  } catch {
    return null
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026',
  rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201D', ldquo: '\u201C',
  copy: '\u00A9', reg: '\u00AE', trade: '\u2122', deg: '\u00B0',
  bull: '\u2022', middot: '\u00B7', rarr: '\u2192', larr: '\u2190',
}

/**
 * Decode HTML entities left over after the DOM text extraction. Some sites
 * (notably WordPress page builders) double-encode content, so cheerio's own
 * decoding passes "&amp;" through literally. Two passes collapse that:
 * "&amp;amp;" → "&amp;" → "&". Unknown entities are left untouched.
 */
export function decodeHtmlEntities(value: string): string {
  if (!value.includes('&')) return value
  let decoded = value
  for (let pass = 0; pass < 2; pass += 1) {
    const next = decoded.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, body: string) => {
      if (body.startsWith('#')) {
        const codePoint = body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10)
        if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
          try {
            return String.fromCodePoint(codePoint)
          } catch {
            return match
          }
        }
        return match
      }
      return NAMED_ENTITIES[body.toLowerCase()] ?? match
    })
    if (next === decoded) break
    decoded = next
  }
  return decoded
}

function cleanInlineText(value: string | undefined | null): string {
  return decodeHtmlEntities(String(value || ''))
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanMultilineText(value: string): string {
  return String(value || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .split(/\n+/)
    .map(cleanInlineText)
    .filter(Boolean)
    .join('\n')
}

function normalizeExtractedText(value: string): string {
  return cleanMultilineText(value)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const normalized = value.toLowerCase()
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(value)
  }
  return result
}

function titleFromUrl(pageUrl: string): string {
  const url = new URL(pageUrl)
  const last = url.pathname.split('/').filter(Boolean).pop()
  if (!last) return url.hostname
  return decodeURIComponent(last)
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}
