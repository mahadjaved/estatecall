export type WebsiteImportStatus =
  | 'idle'
  | 'queued'
  | 'crawling'
  | 'processing'
  | 'importing'
  | 'completed'
  | 'failed'

export type WebsiteImportSchedule = 'manual' | 'daily' | 'weekly' | 'monthly'

export type WebsiteImportPageStatus =
  | 'discovered'
  | 'processing'
  | 'imported'
  | 'unchanged'
  | 'skipped'
  | 'failed'
  | 'deleted'

export interface WebsiteImportRow {
  id: string
  business_id: string
  created_by: string | null
  source_url: string
  normalized_url: string
  root_url: string
  root_hostname: string
  sitemap_url: string | null
  status: WebsiteImportStatus
  schedule: WebsiteImportSchedule
  crawl_version: number
  pages_discovered: number
  pages_imported: number
  pages_failed: number
  pages_skipped: number
  progress_current: number
  progress_total: number
  last_error: string | null
  last_crawl_at: string | null
  next_crawl_at: string | null
  started_at: string | null
  completed_at: string | null
  locked_at: string | null
  created_at: string
  updated_at: string
}

export interface WebsiteImportPageRow {
  id: string
  import_id: string
  business_id: string
  url: string
  canonical_url: string | null
  status: WebsiteImportPageStatus
  page_title: string | null
  page_type: string | null
  content_hash: string | null
  text_content: string | null
  metadata: Record<string, unknown>
  structured_data: Record<string, unknown>
  knowledge_document_id: string | null
  http_status: number | null
  content_type: string | null
  skipped_reason: string | null
  error_message: string | null
  discovered_at: string
  last_seen_at: string | null
  imported_at: string | null
  crawl_version: number
}

export interface DiscoveredPage {
  url: string
  canonicalUrl?: string | null
  source: 'sitemap' | 'crawl' | 'homepage'
}

export interface DiscoveryResult {
  inputUrl: string
  normalizedUrl: string
  rootUrl: string
  rootHostname: string
  sitemapUrl: string | null
  pages: DiscoveredPage[]
  redirected: boolean
}

export interface ExtractedPageContent {
  url: string
  title: string
  description: string | null
  canonicalUrl: string | null
  headings: string[]
  text: string
  wordCount: number
  metadata: Record<string, unknown>
}

export interface ProcessedPageContent {
  title: string
  pageType: string
  summary: string
  importantBusinessInfo: string[]
  serviceAreas: string[]
  servicesOffered: string[]
  contactDetails: {
    emails: string[]
    phones: string[]
    addresses: string[]
  }
  officeHours: string[]
  companyDescription: string | null
  faqs: Array<{ question: string; answer: string }>
  agentInformation: string[]
  propertyInformation: string[]
  metadata: Record<string, unknown>
}
