/**
 * Intelligent content processing.
 *
 * Analyzes each extracted page and determines its type, extracts structured
 * business information, and prepares it for knowledge base import.
 */

import type { ExtractedContent } from './content-extractor'
import type { ExtractedBusinessInfo, PageType } from './types'

/** Keywords that indicate specific page types. */
const PAGE_TYPE_INDICATORS: Record<PageType, { headings: string[]; urls: RegExp[]; content: string[] }> = {
  homepage: {
    headings: ['welcome', 'home'],
    urls: [/^\/?$/, /^\/home/i, /^\/index/i],
    content: ['welcome to', 'we are', 'your trusted'],
  },
  about: {
    headings: ['about us', 'about our', 'our story', 'our team', 'who we are', 'about'],
    urls: [/\/about/i, /\/our-story/i, /\/who-we-are/i],
    content: ['founded in', 'our mission', 'years of experience', 'our team'],
  },
  services: {
    headings: ['services', 'what we do', 'our services', 'how we help'],
    urls: [/\/services/i, /\/what-we-do/i],
    content: ['we offer', 'our services include', 'we provide'],
  },
  contact: {
    headings: ['contact', 'get in touch', 'reach us', 'contact us'],
    urls: [/\/contact/i, /\/get-in-touch/i, /\/reach-us/i],
    content: ['call us', 'email us', 'office hours', 'business hours'],
  },
  listing: {
    headings: ['property', 'listing', 'for sale', 'for rent', 'home for'],
    urls: [/\/listing/i, /\/property/i, /\/homes?\//i, /\/properties/i],
    content: ['bedrooms', 'bathrooms', 'sqft', 'square feet', 'price', 'mls'],
  },
  agent: {
    headings: ['agent', 'realtor', 'our agents', 'meet the team', 'our team'],
    urls: [/\/agent/i, /\/realtor/i, /\/team\//i, /\/staff/i],
    content: ['licensed', 'realtor', 'real estate agent', 'specializing in'],
  },
  testimonial: {
    headings: ['testimonials', 'reviews', 'what clients say', 'client stories'],
    urls: [/\/testimonial/i, /\/review/i],
    content: ['client said', 'highly recommend', 'wonderful experience'],
  },
  faq: {
    headings: ['faq', 'frequently asked', 'common questions'],
    urls: [/\/faq/i, /\/questions/i],
    content: ['question', 'answer', 'how to', 'what is'],
  },
  blog: {
    headings: ['blog', 'articles', 'news', 'updates'],
    urls: [/\/blog/i, /\/article/i, /\/news/i],
    content: ['posted on', 'published', 'author'],
  },
  area: {
    headings: ['neighborhood', 'area', 'community', 'region', 'district'],
    urls: [/\/area/i, /\/neighborhood/i, /\/community/i, /\/region/i],
    content: ['neighborhood', 'school district', 'local amenities', 'area guide'],
  },
  general: {
    headings: [],
    urls: [],
    content: [],
  },
}

/** City/state patterns for service area extraction. */
const CITY_PATTERNS = [
  /(?:serving|served|serves|covering|located in|operating in|available in)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?(?:,\s*[A-Z]{2})?)/g,
  /(?:in|around|near)\s+(?:the\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+area/gi,
]

/**
 * Classify a page based on its URL, headings, and content.
 */
export function classifyPage(url: string, content: ExtractedContent): PageType {
  const urlPath = new URL(url).pathname.toLowerCase()
  const text = content.fullText.toLowerCase()
  const allHeadings = content.headings.join(' ').toLowerCase()

  // URL-based detection (most reliable).
  for (const [type, indicators] of Object.entries(PAGE_TYPE_INDICATORS)) {
    if (type === 'general') continue
    if (indicators.urls.some((pattern) => pattern.test(urlPath))) {
      return type as PageType
    }
  }

  // Heading-based detection.
  for (const [type, indicators] of Object.entries(PAGE_TYPE_INDICATORS)) {
    if (type === 'general' || type === 'homepage') continue
    if (indicators.headings.some((heading) => allHeadings.includes(heading))) {
      return type as PageType
    }
  }

  // Content-based detection.
  for (const [type, indicators] of Object.entries(PAGE_TYPE_INDICATORS)) {
    if (type === 'general' || type === 'homepage') continue
    if (indicators.content.some((phrase) => text.includes(phrase))) {
      return type as PageType
    }
  }

  // Homepage detection (last resort).
  if (urlPath === '/' || urlPath === '' || allHeadings.includes('welcome')) {
    return 'homepage'
  }

  return 'general'
}

/**
 * Extract cities/service areas from page content.
 */
export function extractCities(content: ExtractedContent): string[] {
  const cities = new Set<string>()
  const text = content.fullText

  for (const pattern of CITY_PATTERNS) {
    let match
    while ((match = pattern.exec(text)) !== null) {
      const city = match[1].trim()
      if (city.length > 2 && city.length < 50) {
        cities.add(city)
      }
    }
  }

  // Also look for state abbreviations in context.
  const statePattern = /([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?),\s*([A-Z]{2})\b/g
  let stateMatch
  while ((stateMatch = statePattern.exec(text)) !== null) {
    cities.add(`${stateMatch[1]}, ${stateMatch[2]}`)
  }

  return Array.from(cities).slice(0, 20)
}

/**
 * Extract services offered from page content.
 */
export function extractServices(content: ExtractedContent): string[] {
  const services = new Set<string>()
  const text = content.fullText.toLowerCase()

  const SERVICE_KEYWORDS = [
    'buying', 'selling', 'renting', 'leasing', 'property management',
    'real estate', 'homes for sale', 'listings', 'mortgage',
    'home valuation', 'market analysis', 'investment', 'commercial',
    'residential', 'luxury', 'first-time buyer', 'relocation',
    'property search', 'home search', 'open house', 'virtual tour',
  ]

  for (const keyword of SERVICE_KEYWORDS) {
    if (text.includes(keyword)) {
      services.add(keyword)
    }
  }

  // Look for bullet lists that might contain services.
  const serviceListPattern = /(?:services|we (?:offer|provide|specialize in))[:\s]*\n((?:[-•]\s*.+\n?)+)/gi
  const listMatch = serviceListPattern.exec(content.fullText)
  if (listMatch) {
    const items = listMatch[1].split('\n').filter(Boolean)
    for (const item of items) {
      const clean = item.replace(/^[-•]\s*/, '').trim()
      if (clean.length > 3 && clean.length < 100) {
        services.add(clean)
      }
    }
  }

  return Array.from(services).slice(0, 15)
}

/**
 * Generate a concise summary of the page content.
 */
export function generateSummary(content: ExtractedContent, maxLength = 300): string {
  if (content.metaDescription && content.metaDescription.length > 20) {
    return content.metaDescription
  }

  // Use the first substantial paragraph.
  for (const para of content.paragraphs) {
    if (para.length > 50 && para.length < maxLength) {
      return para
    }
  }

  // Fall back to the first paragraph, truncated.
  if (content.paragraphs.length > 0) {
    const first = content.paragraphs[0]
    return first.length > maxLength ? first.slice(0, maxLength).replace(/\s+\S*$/, '') + '...' : first
  }

  return content.title
}

/**
 * Process a page and extract all business information.
 */
export function processPageContent(url: string, content: ExtractedContent): ExtractedBusinessInfo {
  const pageType = classifyPage(url, content)
  const cities = extractCities(content)
  const services = extractServices(content)
  const summary = generateSummary(content)

  // Extract contact details from the contact info array.
  let contactDetails = null
  if (content.contactDetails.length > 0) {
    const phoneMatch = content.contactDetails.find((c) => c.toLowerCase().startsWith('phone:'))
    const emailMatch = content.contactDetails.find((c) => c.toLowerCase().startsWith('email:'))
    const addressMatch = content.contactDetails.find((c) => c.toLowerCase().startsWith('address:'))

    contactDetails = {
      phone: phoneMatch ? phoneMatch.replace(/^phone:\s*/i, '') : null,
      email: emailMatch ? emailMatch.replace(/^email:\s*/i, '') : null,
      address: addressMatch ? addressMatch.replace(/^address:\s*/i, '') : null,
      socialLinks: {},
    }
  }

  // Extract office hours if present.
  const officeHours: string[] = []
  const hoursPattern = /(?:hours?|open|business hours)[:\s]*([^\n]+(?:\n(?!\s*#)[^\n]+)*)/i
  const hoursMatch = hoursPattern.exec(content.fullText)
  if (hoursMatch) {
    const hoursText = hoursMatch[1].trim()
    officeHours.push(...hoursText.split('\n').map((h) => h.trim()).filter(Boolean).slice(0, 7))
  }

  // Company description from homepage or about page.
  const companyDescription = (pageType === 'homepage' || pageType === 'about')
    ? summary
    : ''

  return {
    pageTitle: content.title,
    pageType,
    summary,
    fullContent: content.fullText,
    cities,
    services,
    contactDetails,
    officeHours,
    companyDescription,
    faqs: content.faqs.map((f) => ({ question: f.question, answer: f.answer })),
    agents: [],
    properties: [],
    testimonials: content.testimonials,
  }
}

/**
 * Format processed content for knowledge base ingestion.
 * Creates a well-structured document that AI agents can effectively use.
 */
export function formatForKnowledge(info: ExtractedBusinessInfo, url: string): string {
  const sections: string[] = []

  // Title and source.
  sections.push(`# ${info.pageTitle}`)
  sections.push(`Source: ${url}`)

  // Summary.
  if (info.summary) {
    sections.push(`\n## Summary\n${info.summary}`)
  }

  // Company description.
  if (info.companyDescription && info.companyDescription !== info.summary) {
    sections.push(`\n## About\n${info.companyDescription}`)
  }

  // Services.
  if (info.services.length > 0) {
    sections.push(`\n## Services Offered\n${info.services.map((s) => `- ${s}`).join('\n')}`)
  }

  // Service areas.
  if (info.cities.length > 0) {
    sections.push(`\n## Service Areas\n${info.cities.map((c) => `- ${c}`).join('\n')}`)
  }

  // Contact information.
  if (info.contactDetails) {
    const contactParts: string[] = []
    if (info.contactDetails.phone) contactParts.push(`Phone: ${info.contactDetails.phone}`)
    if (info.contactDetails.email) contactParts.push(`Email: ${info.contactDetails.email}`)
    if (info.contactDetails.address) contactParts.push(`Address: ${info.contactDetails.address}`)
    if (contactParts.length > 0) {
      sections.push(`\n## Contact Information\n${contactParts.join('\n')}`)
    }
  }

  // Office hours.
  if (info.officeHours.length > 0) {
    sections.push(`\n## Office Hours\n${info.officeHours.join('\n')}`)
  }

  // FAQs.
  if (info.faqs.length > 0) {
    sections.push(`\n## Frequently Asked Questions\n${info.faqs.map((f) => `**Q: ${f.question}**\n${f.answer}`).join('\n\n')}`)
  }

  // Testimonials.
  if (info.testimonials.length > 0) {
    sections.push(`\n## Client Testimonials\n${info.testimonials.map((t) => `"${t}"`).join('\n\n')}`)
  }

  // Full content (if not too long and adds value).
  if (info.fullContent.length > 200 && info.fullContent.length < 5000) {
    sections.push(`\n## Page Content\n${info.fullContent}`)
  }

  return sections.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
