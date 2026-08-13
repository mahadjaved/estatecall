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

  // Listing sites frequently render the visible cards with JavaScript while
  // keeping exact prices, addresses and bed/bath counts in JSON-LD or hydration
  // data. Capture those facts before scripts and other noise are removed.
  const structuredFacts = extractStructuredFacts($, pageUrl)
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
  const visibleLines = collectTextLines($, root)
  const inlineFacts = extractInlinePropertyFacts($, root)
  const lines = uniqueStrings([
    ...structuredFacts.map((fact) => `[Verified structured fact] ${fact}`),
    ...inlineFacts.map((fact) => `[Verified page fact] ${fact}`),
    ...visibleLines,
  ])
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
      structuredFacts,
      inlineFacts,
    },
  }
}

const PROPERTY_FACT_PATTERN =
  /(?:[$£€]\s?\d[\d,.]*|\b(?:price|bed(?:room)?s?|bath(?:room)?s?|sq\.?\s*ft|square\s+feet|floor\s*size|living\s*area|address|for sale|for rent|available|availability|mls)\b)/i

const RELEVANT_SCHEMA_TYPES = new Set([
  'accommodation',
  'apartment',
  'house',
  'offer',
  'place',
  'product',
  'realestatelisting',
  'residence',
  'singlefamilyresidence',
])

function extractStructuredFacts($: CheerioAPI, pageUrl: string): string[] {
  const facts: string[] = []
  const seenObjects = new Set<object>()
  let visitedNodes = 0

  const add = (label: string, value: unknown) => {
    if (facts.length >= 240) return
    const text = scalarText(value)
    if (!text) return
    facts.push(`${label}: ${text}`)
  }

  const metaValue = (...selectors: string[]) => {
    for (const selector of selectors) {
      const value = $(selector).first().attr('content')
      if (value?.trim()) return value.trim()
    }
    return ''
  }

  const metaPrice = metaValue(
    'meta[property="product:price:amount"]',
    'meta[property="og:price:amount"]',
    'meta[itemprop="price"]'
  )
  const metaCurrency = metaValue(
    'meta[property="product:price:currency"]',
    'meta[property="og:price:currency"]',
    'meta[itemprop="priceCurrency"]'
  )
  if (metaPrice) add('Price', [metaCurrency, metaPrice].filter(Boolean).join(' '))
  add('Street address', metaValue('meta[property="place:location:street_address"]'))
  add('Locality', metaValue('meta[property="place:location:locality"]'))
  add('Region', metaValue('meta[property="place:location:region"]'))

  const visit = (value: unknown, depth = 0) => {
    if (depth > 18 || visitedNodes >= 12_000 || facts.length >= 240 || value == null) return
    visitedNodes += 1
    if (Array.isArray(value)) {
      for (const child of value) visit(child, depth + 1)
      return
    }
    if (typeof value !== 'object') return
    if (seenObjects.has(value as object)) return
    seenObjects.add(value as object)

    const row = value as Record<string, unknown>
    const normalized = new Map(
      Object.entries(row).map(([key, child]) => [
        key.toLocaleLowerCase().replace(/[^a-z0-9]/g, ''),
        child,
      ])
    )
    const get = (...keys: string[]) => {
      for (const key of keys) {
        const found = normalized.get(key.toLocaleLowerCase().replace(/[^a-z0-9]/g, ''))
        if (found !== undefined && found !== null) return found
      }
      return undefined
    }
    const schemaType = get('@type', 'type')
    const schemaTypes = (Array.isArray(schemaType) ? schemaType : [schemaType])
      .map((item) => String(item || '').toLocaleLowerCase().replace(/[^a-z]/g, ''))
      .filter(Boolean)
    const keys = [...normalized.keys()]
    const hasPropertySignal = keys.some((key) =>
      /^(price|listprice|askingprice|currentprice|lowprice|highprice|pricecurrency|offers?|address|streetaddress|numberofbedrooms|bedrooms?|bedroomcount|beds|numberofbathroomstotal|bathrooms?|bathroomcount|baths|floorsize|livingarea|squarefeet|sqft|amenityfeature|amenities|mls|mlsid|mlsnumber|listingid|propertytype)$/.test(key)
    )
    const relevantType = schemaTypes.some((type) => RELEVANT_SCHEMA_TYPES.has(type))

    if (relevantType || hasPropertySignal) {
      add('Listing name', get('name', 'headline', 'title', 'listingName'))
      add('Property type', get('propertyType', '@type', 'type'))
      add('Price', get('price', 'listPrice', 'askingPrice', 'currentPrice'))
      add('Price currency', get('priceCurrency', 'currency'))
      add('Low price', get('lowPrice'))
      add('High price', get('highPrice'))
      add('Availability', readableAvailability(get('availability', 'listingStatus', 'status')))
      add('Bedrooms', get('numberOfBedrooms', 'bedrooms', 'bedroomCount', 'beds'))
      add('Bathrooms', get('numberOfBathroomsTotal', 'bathrooms', 'bathroomCount', 'baths'))
      add('Rooms', get('numberOfRooms', 'rooms'))
      add('Floor size', measurementText(get('floorSize', 'livingArea', 'area', 'squareFeet', 'sqft')))
      add('MLS number', get('mlsNumber', 'mls', 'mlsId', 'listingId', 'productID', 'sku'))
      add(
        'Address',
        addressText(
          get('address') || {
            streetAddress: get('streetAddress', 'street'),
            addressLocality: get('addressLocality', 'city'),
            addressRegion: get('addressRegion', 'state', 'region'),
            postalCode: get('postalCode', 'zip', 'zipCode'),
            addressCountry: get('addressCountry', 'country'),
          }
        )
      )
      add('Listing URL', get('url', 'listingUrl'))
      add('Telephone', get('telephone', 'phone'))
      add('Amenities', amenityText(get('amenityFeature', 'amenities', 'features')))
    }

    for (const child of Object.values(row)) visit(child, depth + 1)
  }

  $('script[type="application/ld+json"], script#__NEXT_DATA__, script[type="application/json"]').each((_, element) => {
    if (facts.length >= 240 || visitedNodes >= 12_000) return
    const raw = $(element).html()?.trim() || ''
    if (!raw || raw.length > 2_000_000) return
    try {
      visit(JSON.parse(raw))
    } catch {
      // Invalid analytics/config blobs are common and contain no usable facts.
    }
  })

  // The source URL is useful when hydration data only exposes a relative URL.
  if (facts.length > 0) add('Source page', pageUrl)
  return uniqueStrings(facts)
}

function extractInlinePropertyFacts($: CheerioAPI, root: cheerio.Cheerio<any>): string[] {
  const facts: string[] = []
  const selectors = [
    '[itemprop="price"]',
    '[itemprop="priceCurrency"]',
    '[itemprop="streetAddress"]',
    '[itemprop="addressLocality"]',
    '[itemprop="addressRegion"]',
    '[itemprop="numberOfBedrooms"]',
    '[itemprop="numberOfBathroomsTotal"]',
    '[itemprop="floorSize"]',
    '[data-testid*="price" i]',
    '[data-testid*="bed" i]',
    '[data-testid*="bath" i]',
    '[data-testid*="address" i]',
    '[class*="property-price" i]',
    '[class*="listing-price" i]',
    '[class*="property-address" i]',
    '[class*="listing-address" i]',
  ]

  root.find(selectors.join(',')).each((_, element) => {
    if (facts.length >= 120) return
    const node = $(element)
    const value = cleanInlineText(node.attr('content') || node.attr('value') || node.text())
    if (!value || value.length > 320) return
    const itemProp = node.attr('itemprop')
    facts.push(itemProp ? `${humanizeKey(itemProp)}: ${value}` : value)
  })

  return uniqueStrings(facts)
}

function scalarText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') {
    return cleanInlineText(String(value)).slice(0, 500)
  }
  if (typeof value === 'boolean') return String(value)
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const row = value as Record<string, unknown>
    return scalarText(row.value ?? row.name ?? row['@value'])
  }
  return ''
}

function measurementText(value: unknown): string {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const row = value as Record<string, unknown>
    return [scalarText(row.value), scalarText(row.unitText || row.unitCode)].filter(Boolean).join(' ')
  }
  return scalarText(value)
}

function addressText(value: unknown): string {
  if (typeof value === 'string') return cleanInlineText(value)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const row = value as Record<string, unknown>
  return [
    row.streetAddress,
    row.addressLocality,
    row.addressRegion,
    row.postalCode,
    typeof row.addressCountry === 'object'
      ? (row.addressCountry as Record<string, unknown>).name
      : row.addressCountry,
  ]
    .map(scalarText)
    .filter(Boolean)
    .join(', ')
}

function amenityText(value: unknown): string {
  const values = Array.isArray(value) ? value : value == null ? [] : [value]
  return values
    .map((item) => {
      if (typeof item === 'string') return item
      if (!item || typeof item !== 'object') return ''
      const row = item as Record<string, unknown>
      if (row.value === false) return ''
      return scalarText(row.name ?? row.value)
    })
    .filter(Boolean)
    .slice(0, 30)
    .join(', ')
}

function readableAvailability(value: unknown): string {
  const text = scalarText(value)
  if (!text) return ''
  return text.split(/[\/#]/).filter(Boolean).pop() || text
}

function humanizeKey(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/^./, (char) => char.toUpperCase())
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
    const nodeText = cleanInlineText(node.text())
    const textLength = nodeText.length
    if (textLength < 120) return
    // A listing grid is naturally link-heavy because every property card is a
    // link. Removing it used to erase the only server-rendered prices before
    // extraction. Keep link-heavy regions that contain recognizable facts.
    if (PROPERTY_FACT_PATTERN.test(nodeText)) return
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
