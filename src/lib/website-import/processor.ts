import crypto from 'node:crypto'
import type { ExtractedPageContent, ProcessedPageContent } from './types'

const SERVICE_KEYWORDS = [
  'buying',
  'selling',
  'rentals',
  'lettings',
  'leasing',
  'property management',
  'valuation',
  'appraisal',
  'mortgage',
  'relocation',
  'commercial',
  'residential',
  'investment',
  'consultation',
  'staging',
  'tenant placement',
  'landlord',
]

const PAGE_TYPE_RULES: Array<{ type: string; terms: string[] }> = [
  { type: 'contact', terms: ['contact', 'get-in-touch', 'location', 'office'] },
  { type: 'about', terms: ['about', 'our-story', 'company', 'team'] },
  { type: 'services', terms: ['service', 'services', 'buy', 'sell', 'rent', 'property-management'] },
  { type: 'faq', terms: ['faq', 'faqs', 'frequently-asked'] },
  { type: 'testimonials', terms: ['testimonial', 'review', 'reviews', 'success-stories'] },
  { type: 'agent', terms: ['agent', 'realtor', 'broker', 'advisor', 'team'] },
  { type: 'property', terms: ['property', 'properties', 'listing', 'listings', 'homes', 'apartments', 'villa'] },
  { type: 'blog', terms: ['blog', 'news', 'insights', 'article'] },
]

export function contentHash(text: string): string {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim()
  return crypto.createHash('sha256').update(normalized).digest('hex')
}

export function analyzeExtractedPage(extracted: ExtractedPageContent): ProcessedPageContent {
  const lines = textLines(extracted.text)
  const pageType = classifyPage(extracted.url, extracted.title, extracted.headings)
  const contactDetails = extractContactDetails(extracted.text)
  const officeHours = extractOfficeHours(lines)
  const faqs = extractFaqs(lines)
  const servicesOffered = extractServices(lines, extracted.headings)
  const serviceAreas = extractServiceAreas(lines)
  const propertyInformation = extractPropertyInformation(lines, pageType)
  const agentInformation = extractAgentInformation(lines, pageType)
  const summary = summarize(extracted, pageType)
  const companyDescription = pageType === 'home' || pageType === 'about' ? summary : null

  const importantBusinessInfo = uniqueStrings([
    ...contactDetails.emails.map((email) => `Email: ${email}`),
    ...contactDetails.phones.map((phone) => `Phone: ${phone}`),
    ...officeHours.map((hours) => `Office hours: ${hours}`),
    ...servicesOffered.map((service) => `Service: ${service}`),
    ...serviceAreas.map((area) => `Service area: ${area}`),
  ])

  return {
    title: extracted.title,
    pageType,
    summary,
    importantBusinessInfo,
    serviceAreas,
    servicesOffered,
    contactDetails,
    officeHours,
    companyDescription,
    faqs,
    agentInformation,
    propertyInformation,
    metadata: {
      ...extracted.metadata,
      pageType,
      summary,
      importantBusinessInfo,
      serviceAreas,
      servicesOffered,
      contactDetails,
      officeHours,
      faqs,
      agentInformation,
      propertyInformation,
    },
  }
}

export function buildKnowledgeDocumentContent(args: {
  url: string
  extracted: ExtractedPageContent
  processed: ProcessedPageContent
  importedAt: string
  crawlVersion: number
  /** AI-organized rewrite of the raw page text (invisible tidy pass). */
  organizedContent?: string | null
}): string {
  const { url, extracted, processed, importedAt, crawlVersion, organizedContent } = args
  const sections: string[] = []

  sections.push('Website knowledge import')
  sections.push(`Source page: ${url}`)
  sections.push(`Import date: ${new Date(importedAt).toISOString()}`)
  sections.push(`Last updated from website: ${new Date(importedAt).toISOString()}`)
  sections.push(`Crawl version: ${crawlVersion}`)
  sections.push(`Page title: ${processed.title}`)
  sections.push(`Page type: ${processed.pageType}`)

  if (organizedContent?.trim()) {
    // Keep the readable AI-organized brief as the primary body. Appending the
    // entire scrape made imported documents noisy and harder for the answering
    // model to follow, so only a compact deterministic fact ledger is retained
    // beside it. This ledger restores exact prices/details if the summary
    // happens to omit them without exposing menus and glued card text.
    sections.push('Page content')
    sections.push(organizedContent.trim())

    const structuredFacts = Array.isArray(extracted.metadata.structuredFacts)
      ? extracted.metadata.structuredFacts.map(String)
      : []
    const verifiedFacts = [
      ...structuredFacts,
      ...processed.propertyInformation,
      ...processed.contactDetails.emails.map((email) => `Email: ${email}`),
      ...processed.contactDetails.phones.map((phone) => `Phone: ${phone}`),
      ...processed.contactDetails.addresses.map((address) => `Address: ${address}`),
      ...processed.officeHours.map((hours) => `Office hours: ${hours}`),
    ]
    appendList(sections, 'Verified source facts', verifiedFacts)
    return sections.filter(Boolean).join('\n\n')
  }

  // Deterministic fallback when the tidy pass is unavailable.
  if (extracted.description) sections.push(`Meta description: ${extracted.description}`)
  if (processed.summary) sections.push(`Summary: ${processed.summary}`)

  appendList(sections, 'Important business information', processed.importantBusinessInfo)
  appendList(sections, 'Services offered', processed.servicesOffered)
  appendList(sections, 'Cities and service areas', processed.serviceAreas)
  appendList(sections, 'Office hours', processed.officeHours)
  appendList(sections, 'Agent information', processed.agentInformation)
  appendList(sections, 'Property information', processed.propertyInformation)

  const contact: string[] = [
    ...processed.contactDetails.emails.map((email) => `Email: ${email}`),
    ...processed.contactDetails.phones.map((phone) => `Phone: ${phone}`),
    ...processed.contactDetails.addresses.map((address) => `Address: ${address}`),
  ]
  appendList(sections, 'Contact details', contact)

  if (processed.faqs.length > 0) {
    sections.push('Frequently asked questions')
    for (const faq of processed.faqs) {
      sections.push(`Q: ${faq.question}`)
      sections.push(`A: ${faq.answer}`)
    }
  }

  if (extracted.headings.length > 0) appendList(sections, 'Page headings', extracted.headings)

  sections.push('Clean page content')
  sections.push(extracted.text)

  return sections.filter(Boolean).join('\n\n')
}

function classifyPage(url: string, title: string, headings: string[]): string {
  const parsed = new URL(url)
  if (parsed.pathname === '/' || parsed.pathname === '') return 'home'
  const haystack = `${parsed.pathname} ${title} ${headings.slice(0, 8).join(' ')}`.toLowerCase()
  for (const rule of PAGE_TYPE_RULES) {
    if (rule.terms.some((term) => haystack.includes(term))) return rule.type
  }
  return 'content'
}

function summarize(extracted: ExtractedPageContent, pageType: string): string {
  const description = extracted.description?.trim()
  if (description && description.length >= 40) return clampSentence(description, 600)

  const lines = textLines(extracted.text).filter((line) => !line.startsWith('- '))
  const preferred = lines.find((line) => line.length >= 90 && line.length <= 700) || lines.find((line) => line.length >= 50) || lines[0] || ''
  if (!preferred) return `${pageTypeLabel(pageType)} page from ${new URL(extracted.url).hostname}.`
  return clampSentence(preferred, 700)
}

function pageTypeLabel(pageType: string): string {
  return pageType.charAt(0).toUpperCase() + pageType.slice(1)
}

function extractContactDetails(text: string): ProcessedPageContent['contactDetails'] {
  const emails = uniqueStrings(text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).slice(0, 10)
  const phones = uniqueStrings(
    (text.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || [])
      .map((phone) => phone.replace(/\s+/g, ' ').trim())
      .filter((phone) => {
        const digits = phone.replace(/\D/g, '')
        return digits.length >= 8 && digits.length <= 15
      })
  ).slice(0, 10)

  const addresses = uniqueStrings(
    textLines(text).filter((line) =>
      /\b(avenue|ave\.?|street|st\.?|road|rd\.?|boulevard|blvd\.?|drive|dr\.?|lane|ln\.?|suite|floor|office|tower|building)\b/i.test(line)
    )
  ).slice(0, 8)

  return { emails, phones, addresses }
}

function extractOfficeHours(lines: string[]): string[] {
  return uniqueStrings(
    lines.filter((line) =>
      /\b(mon(day)?|tue(sday)?|wed(nesday)?|thu(rsday)?|fri(day)?|sat(urday)?|sun(day)?|weekdays?|weekends?|hours?|open|closed)\b/i.test(line) &&
      /(\d{1,2}(:\d{2})?\s?(am|pm)?\s?[-–to]+\s?\d{1,2}(:\d{2})?\s?(am|pm)?|closed|by appointment)/i.test(line)
    )
  ).slice(0, 12)
}

function extractFaqs(lines: string[]): Array<{ question: string; answer: string }> {
  const faqs: Array<{ question: string; answer: string }> = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.endsWith('?') || line.length < 8 || line.length > 220) continue
    const answerLines: string[] = []
    for (let next = index + 1; next < Math.min(lines.length, index + 5); next += 1) {
      if (lines[next].endsWith('?')) break
      if (lines[next].length > 0) answerLines.push(lines[next])
      if (answerLines.join(' ').length > 450) break
    }
    const answer = clampSentence(answerLines.join(' '), 550)
    if (answer.length >= 20) faqs.push({ question: line, answer })
  }
  return faqs.slice(0, 20)
}

function extractServices(lines: string[], headings: string[]): string[] {
  const candidates = [...headings, ...lines]
  return uniqueStrings(
    candidates
      .filter((line) => SERVICE_KEYWORDS.some((keyword) => line.toLowerCase().includes(keyword)))
      .map((line) => line.replace(/^-\s*/, '').trim())
      .filter((line) => line.length >= 4 && line.length <= 180)
  ).slice(0, 20)
}

function extractServiceAreas(lines: string[]): string[] {
  const areas: string[] = []
  for (const line of lines) {
    if (!/\b(serving|service areas?|areas we serve|communities|neighborhoods|neighbourhoods|locations?|cities)\b/i.test(line)) continue
    areas.push(line.replace(/^-\s*/, '').trim())
  }
  return uniqueStrings(areas.filter((area) => area.length >= 4 && area.length <= 220)).slice(0, 20)
}

function extractPropertyInformation(lines: string[], pageType: string): string[] {
  if (pageType !== 'property' && !lines.some((line) => /\b(bed|bath|sq\.?\s?ft|price|for sale|for rent|listing)\b/i.test(line))) return []
  return uniqueStrings(
    lines.filter((line) =>
      /([$£€]\s?\d[\d,.]*|\b\d+\s?(bed|beds|bedroom|bedrooms|bath|baths|bathroom|bathrooms)\b|sq\.?\s?ft|for sale|for rent|available|sold|rented|listing)/i.test(line)
    )
  ).slice(0, 24)
}

function extractAgentInformation(lines: string[], pageType: string): string[] {
  if (pageType !== 'agent' && pageType !== 'about') return []
  return uniqueStrings(
    lines.filter((line) =>
      /\b(realtor|agent|broker|advisor|licen[cs]e|team|founder|principal|director|specialist|years of experience)\b/i.test(line)
    )
  ).slice(0, 20)
}

function textLines(text: string): string[] {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function appendList(sections: string[], title: string, values: string[]) {
  const cleaned = uniqueStrings(values.map((value) => value.trim()).filter(Boolean))
  if (cleaned.length === 0) return
  sections.push(title)
  sections.push(cleaned.map((value) => `- ${value.replace(/^-\s*/, '')}`).join('\n'))
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const cleaned = value.replace(/\s+/g, ' ').trim()
    const key = cleaned.toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(cleaned)
  }
  return result
}

function clampSentence(text: string, maxLength: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (cleaned.length <= maxLength) return cleaned
  const slice = cleaned.slice(0, maxLength)
  const sentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '))
  if (sentenceEnd > maxLength * 0.45) return slice.slice(0, sentenceEnd + 1).trim()
  const space = slice.lastIndexOf(' ')
  return `${slice.slice(0, space > 0 ? space : maxLength).trim()}…`
}
