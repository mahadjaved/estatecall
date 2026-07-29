/**
 * Shared types for the Website Knowledge Import system.
 *
 * Defines the shapes for crawl jobs, discovered pages, extracted content,
 * and configuration that flows through the crawler pipeline.
 */

export type ImportJobStatus =
  | 'queued'
  | 'crawling'
  | 'processing'
  | 'importing'
  | 'completed'
  | 'failed'

export type PageStatus =
  | 'pending'
  | 'crawled'
  | 'processed'
  | 'imported'
  | 'skipped'
  | 'failed'

export type AutoRefreshInterval = 'manual' | 'daily' | 'weekly' | 'monthly'

export interface WebsiteImportJob {
  id: string
  business_id: string
  website_url: string
  status: ImportJobStatus
  pages_discovered: number
  pages_processed: number
  pages_imported: number
  pages_failed: number
  pages_skipped: number
  error_message: string | null
  started_at: string | null
  completed_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface WebsiteImportPage {
  id: string
  job_id: string
  business_id: string
  url: string
  normalized_url: string
  title: string | null
  page_type: string | null
  content_hash: string | null
  raw_content: string | null
  extracted_content: string | null
  metadata: Record<string, unknown>
  status: PageStatus
  error_message: string | null
  knowledge_document_id: string | null
  discovered_at: string
  crawled_at: string | null
  processed_at: string | null
  imported_at: string | null
  created_at: string
}

export interface WebsiteImportConfig {
  id: string
  business_id: string
  website_url: string | null
  auto_refresh: AutoRefreshInterval
  last_crawl_at: string | null
  last_crawl_job_id: string | null
  total_pages_imported: number
  created_at: string
  updated_at: string
}

/** Structured business information extracted from a page. */
export interface ExtractedBusinessInfo {
  pageTitle: string
  pageType: PageType
  summary: string
  fullContent: string
  cities: string[]
  services: string[]
  contactDetails: ExtractedContactDetails | null
  officeHours: string[]
  companyDescription: string
  faqs: ExtractedFAQ[]
  agents: ExtractedAgent[]
  properties: ExtractedProperty[]
  testimonials: string[]
}

export type PageType =
  | 'homepage'
  | 'about'
  | 'services'
  | 'contact'
  | 'listing'
  | 'agent'
  | 'testimonial'
  | 'faq'
  | 'blog'
  | 'area'
  | 'general'

export interface ExtractedContactDetails {
  phone: string | null
  email: string | null
  address: string | null
  socialLinks: Record<string, string>
}

export interface ExtractedFAQ {
  question: string
  answer: string
}

export interface ExtractedAgent {
  name: string
  title: string | null
  bio: string | null
  phone: string | null
  email: string | null
  specialties: string[]
  photo: string | null
}

export interface ExtractedProperty {
  title: string
  address: string | null
  price: string | null
  description: string | null
  bedrooms: number | null
  bathrooms: number | null
  area: string | null
  propertyType: string | null
  features: string[]
}

/** Public-facing status returned to the dashboard. */
export interface ImportStatusResponse {
  job: WebsiteImportJob | null
  config: WebsiteImportConfig | null
  pages: {
    total: number
    imported: number
    failed: number
    skipped: number
    pending: number
  }
  recentPages: WebsiteImportPage[]
}

/** Validation result for URL normalization. */
export interface NormalizedUrl {
  original: string
  normalized: string
  hostname: string
  isHttps: boolean
  redirectTarget: string | null
}

/** Error code for import failures surfaced to the UI. */
export type ImportErrorCode =
  | 'invalid_url'
  | 'unreachable'
  | 'rate_limited'
  | 'timeout'
  | 'no_content'
  | 'dns_failure'
  | 'ssl_error'
  | 'blocked_by_robots'
  | 'internal_error'

export class WebsiteImportError extends Error {
  code: ImportErrorCode
  constructor(message: string, options: { code: ImportErrorCode }) {
    super(message)
    this.name = 'WebsiteImportError'
    this.code = options.code
  }
}
