/**
 * Website Knowledge Import system.
 *
 * Public surface for the crawler pipeline that discovers, extracts, and
 * imports website content into the AI Knowledge Base.
 */

export { startWebsiteImport } from './crawler'
export { validateWebsiteUrl, normalizeUrl, isSameDomain, shouldCrawlUrl } from './url-utils'
export { extractContent } from './content-extractor'
export { processPageContent, formatForKnowledge, classifyPage } from './content-processor'
export { importPageToKnowledge, removeStaleKnowledgeEntries } from './knowledge-importer'

export type {
  ImportJobStatus,
  PageStatus,
  AutoRefreshInterval,
  WebsiteImportJob,
  WebsiteImportPage,
  WebsiteImportConfig,
  ExtractedBusinessInfo,
  PageType,
  ExtractedContactDetails,
  ExtractedFAQ,
  ExtractedAgent,
  ExtractedProperty,
  ImportStatusResponse,
  NormalizedUrl,
  ImportErrorCode,
} from './types'

export { WebsiteImportError } from './types'
