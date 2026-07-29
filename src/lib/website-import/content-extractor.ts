/**
 * Content extraction from HTML pages.
 *
 * Strips navigation, footers, ads, scripts, and other boilerplate,
 * keeping only meaningful business content: headings, paragraphs,
 * lists, FAQs, contact info, agent bios, testimonials, and listings.
 */

import * as cheerio from 'cheerio'

/** CSS selectors for elements to remove (boilerplate, not content). */
const REMOVE_SELECTORS = [
  'script', 'style', 'noscript', 'iframe',
  'nav', 'header', 'footer',
  '.nav', '.navigation', '.main-nav', '.navbar', '.menu', '.main-menu',
  '.footer', '.site-footer', '.page-footer',
  '.sidebar', '.widget', '.widgets',
  '.cookie-banner', '.cookie-notice', '.cookie-consent', '.gdpr', '.consent',
  '.social-share', '.share-buttons', '.sharing',
  '.breadcrumb', '.breadcrumbs',
  '.pagination', '.pager',
  '.ad', '.ads', '.advertisement', '.ad-banner', '.ad-slot',
  '.popup', '.modal', '.overlay', '.lightbox',
  '.search-form', '.search-box',
  '#cookie', '#cookies', '#consent',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
  '[aria-hidden="true"]',
  '.skip-link', '.skip-to-content',
  '.back-to-top', '.scroll-top',
  '.newsletter-signup', '.subscribe', '.subscription',
  '.related-posts', '.similar-listings',
  'amp-sidebar', 'amp-ad',
]

/**
 * Safely execute an extraction function, returning a default value on error.
 * This ensures a single extraction failure doesn't break the entire pipeline.
 */
function safeExtract<T>(fn: () => T, defaultValue: T): T {
  try {
    return fn()
  } catch (err) {
    console.error('[website-import] Extraction step failed:', err instanceof Error ? err.message : String(err))
    return defaultValue
  }
}

/**
 * Extract the main content from an HTML page.
 * Returns cleaned text plus structured metadata.
 */
export function extractContent(html: string): ExtractedContent {
  const $ = cheerio.load(html)

  // Remove boilerplate elements.
  for (const selector of REMOVE_SELECTORS) {
    try { $(selector).remove() } catch { /* ignore invalid selectors */ }
  }

  // Extract title.
  const title = safeExtract(() => getPageTitle($), '')

  // Extract meta description.
  const metaDescription = safeExtract(
    () => $('meta[name="description"]').attr('content') || '',
    ''
  )

  // Extract Open Graph data.
  const ogTitle = safeExtract(
    () => $('meta[property="og:title"]').attr('content') || '',
    ''
  )
  const ogDescription = safeExtract(
    () => $('meta[property="og:description"]').attr('content') || '',
    ''
  )

  // Extract structured sections — always from the full document root.
  // Boilerplate removal already strips noise, so scoping to a main element
  // is unnecessary and was causing errors when it returned a Cheerio
  // collection instead of a CheerioAPI callable.
  const headings = safeExtract(() => extractHeadings($), [])
  const paragraphs = safeExtract(() => extractParagraphs($), [])
  const lists = safeExtract(() => extractLists($), [])
  const faqs = safeExtract(() => extractFAQs($), [])
  const contactInfo = safeExtract(() => extractContactInfo($), [])
  const testimonials = safeExtract(() => extractTestimonials($), [])

  // Build the cleaned text.
  const parts: string[] = []
  if (title) parts.push(`# ${title}\n`)
  if (metaDescription) parts.push(`## Summary\n${metaDescription}\n`)
  if (headings.length > 0) parts.push(headings.join('\n'))
  if (paragraphs.length > 0) parts.push(paragraphs.join('\n\n'))
  if (lists.length > 0) parts.push(lists.join('\n'))
  if (faqs.length > 0) parts.push(faqs.map((f) => `Q: ${f.question}\nA: ${f.answer}`).join('\n\n'))
  if (contactInfo.length > 0) parts.push(`## Contact Information\n${contactInfo.join('\n')}`)
  if (testimonials.length > 0) parts.push(`## Testimonials\n${testimonials.map((t) => `"${t}"`).join('\n\n')}`)

  const fullText = parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim()

  return {
    title: ogTitle || title,
    metaDescription: ogDescription || metaDescription,
    fullText,
    headings: headings.map((h) => h.replace(/^#+\s*/, '')),
    paragraphs,
    contactDetails: contactInfo,
    faqs,
    testimonials,
    wordCount: fullText.split(/\s+/).filter(Boolean).length,
  }
}

function getPageTitle($: cheerio.CheerioAPI): string {
  const ogTitle = $('meta[property="og:title"]').attr('content')
  if (ogTitle) return ogTitle.trim()
  const h1 = $('h1').first().text().trim()
  if (h1) return h1
  const titleTag = $('title').text().trim()
  return titleTag.split(' | ')[0].split(' - ')[0].trim()
}

function extractHeadings($: cheerio.CheerioAPI): string[] {
  const headings: string[] = []

  $('h1, h2, h3, h4, h5, h6').each((_, el) => {
    const text = $(el).text().trim()
    if (text.length > 0 && text.length < 200) {
      const level = ($(el).prop('tagName') || 'h2').toLowerCase()
      const prefix = level === 'h1' ? '# ' : level === 'h2' ? '## ' : level === 'h3' ? '### ' : '#### '
      headings.push(`${prefix}${text}`)
    }
  })

  return headings
}

function extractParagraphs($: cheerio.CheerioAPI): string[] {
  const paragraphs: string[] = []

  $('p').each((_, el) => {
    const text = $(el).text().trim()
    if (text.length > 20 && text.length < 2000) {
      paragraphs.push(text)
    }
  })

  return paragraphs
}

function extractLists($: cheerio.CheerioAPI): string[] {
  const lists: string[] = []

  $('ul, ol').each((_, listEl) => {
    const items: string[] = []
    $(listEl).find('> li').each((_, li) => {
      const text = $(li).text().trim()
      if (text.length > 5) items.push(text)
    })
    if (items.length >= 2) {
      lists.push(items.map((item) => `- ${item}`).join('\n'))
    }
  })

  return lists
}

interface FAQ {
  question: string
  answer: string
}

function extractFAQs($: cheerio.CheerioAPI): FAQ[] {
  const faqs: FAQ[] = []

  // Schema.org FAQ structured data.
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).html() || '{}')
      const items = Array.isArray(data) ? data : [data]
    for (const item of items) {
      if (item['@type'] === 'FAQPage' && Array.isArray(item.mainEntity)) {
        for (const q of item.mainEntity) {
          if (q['@type'] === 'Question' && q.name && q.acceptedAnswer?.text) {
            faqs.push({ question: q.name, answer: q.acceptedAnswer.text.replace(/<[^>]+>/g, '').trim() })
          }
        }
      }
    }
    } catch {
      // Invalid JSON-LD, skip.
    }
  })

  // Pattern-based FAQ detection (common heading patterns).
  $('h2, h3, h4').each((_, heading) => {
    const headingText = $(heading).text().trim().toLowerCase()
    if (headingText.includes('faq') || headingText.includes('frequently asked') || headingText.includes('common question')) {
      const nextElements: string[] = []
      let el = $(heading).next()
      let count = 0
      while (count < 20 && el.length > 0) {
        const tag = el.prop('tagName')?.toLowerCase()
        if (tag && /^h[1-3]$/.test(tag)) break
        const text = el.text().trim()
        if (text) nextElements.push(text)
        el = el.next()
        count++
      }

      // Try to pair questions and answers.
      for (let i = 0; i < nextElements.length - 1; i += 2) {
        if (nextElements[i].endsWith('?') || nextElements[i].length < 100) {
          faqs.push({ question: nextElements[i], answer: nextElements[i + 1] || '' })
        }
      }
    }
  })

  return faqs
}

function extractContactInfo($: cheerio.CheerioAPI): string[] {
  const info: string[] = []

  // Schema.org LocalBusiness structured data.
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).html() || '{}')
      const items = Array.isArray(data) ? data : [data]
      for (const item of items) {
        if (item.telephone) info.push(`Phone: ${item.telephone}`)
        if (item.email) info.push(`Email: ${item.email}`)
        if (item.address) {
          const addr = typeof item.address === 'string' ? item.address : [
            item.address.streetAddress,
            item.address.addressLocality,
            item.address.addressRegion,
            item.address.postalCode,
          ].filter(Boolean).join(', ')
          if (addr) info.push(`Address: ${addr}`)
        }
      }
    } catch {
      // Invalid JSON-LD.
    }
  })

  // Common contact patterns in the page text.
  const bodyText = $('body').text()

  // Phone numbers.
  const phoneRegex = /(?:\+?1[-.\s]?)?\(?[0-9]{3}\)?[-.\s]?[0-9]{3}[-.\s]?[0-9]{4}/g
  const phones = new Set<string>()
  const phoneMatches = bodyText.match(phoneRegex)
  if (phoneMatches) {
    for (const p of phoneMatches) {
      phones.add(p.trim())
    }
  }
  for (const phone of Array.from(phones).slice(0, 3)) {
    if (!info.some((i) => i.includes(phone))) {
      info.push(`Phone: ${phone}`)
    }
  }

  // Email addresses.
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
  const emails = new Set<string>()
  const emailMatches = bodyText.match(emailRegex)
  if (emailMatches) {
    for (const e of emailMatches) {
      if (!e.includes('example') && !e.includes('sentry') && !e.includes('webpack')) {
        emails.add(e.trim())
      }
    }
  }
  for (const email of Array.from(emails).slice(0, 3)) {
    if (!info.some((i) => i.includes(email))) {
      info.push(`Email: ${email}`)
    }
  }

  return info
}

function extractTestimonials($: cheerio.CheerioAPI): string[] {
  const testimonials: string[] = []

  const testimonialSelectors = [
    '.testimonial', '.testimonials', '.review', '.reviews',
    '.quote', '.client-quote', '.client-testimonial',
    '[class*="testimonial"]', '[class*="review"]',
  ]

  for (const selector of testimonialSelectors) {
    $(selector).each((_, el) => {
      const text = $(el).text().trim()
      if (text.length > 30 && text.length < 1000) {
        const clean = text.replace(/\s+/g, ' ').trim()
        if (!testimonials.includes(clean)) {
          testimonials.push(clean)
        }
      }
    })
    if (testimonials.length > 0) break
  }

  return testimonials.slice(0, 10)
}

export interface ExtractedContent {
  title: string
  metaDescription: string
  fullText: string
  headings: string[]
  paragraphs: string[]
  contactDetails: string[]
  faqs: FAQ[]
  testimonials: string[]
  wordCount: number
}
