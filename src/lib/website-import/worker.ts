import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { reindexDocument } from '@/lib/ai/knowledge'
import type { AiConfig } from '@/lib/ai/types'
import { discoverWebsite } from './discovery'
import { extractCleanContent } from './extract'
import { WebsiteImportFetcher, isHtmlContentType } from './fetch'
import { analyzeExtractedPage, buildKnowledgeDocumentContent, contentHash } from './processor'
import { loadTidyConfig, tidyWebsitePageContent } from './tidy'
import type { DiscoveredPage, WebsiteImportPageRow, WebsiteImportRow, WebsiteImportStatus } from './types'
import { sanitizeCrawlerError, websiteImportConcurrency } from './url'

const RUNNING_STATUSES: WebsiteImportStatus[] = ['queued', 'crawling', 'processing', 'importing']
const TERMINAL_PAGE_STATUSES = new Set(['imported', 'unchanged', 'skipped', 'failed'])
const STALE_LOCK_MS = 15 * 60 * 1000
const MIN_MEANINGFUL_WORDS = 25
// Bump whenever deterministic document construction changes. An unchanged
// source page is rebuilt once under the new format instead of keeping an old
// AI-only summary forever.
const KNOWLEDGE_FORMAT_VERSION = 2

type JsonObject = Record<string, unknown>

interface ProcessCounters {
  processed: number
  imported: number
  failed: number
  skipped: number
}

export function isImportRunning(status: WebsiteImportStatus): boolean {
  return RUNNING_STATUSES.includes(status)
}

export function isFreshLock(lockedAt: string | null): boolean {
  if (!lockedAt) return false
  const timestamp = new Date(lockedAt).getTime()
  return Number.isFinite(timestamp) && Date.now() - timestamp < STALE_LOCK_MS
}

export async function runWebsiteImportJob(importId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  const row = await loadImport(supabase, importId)
  if (!row) return

  if (isImportRunning(row.status) && row.status !== 'queued' && isFreshLock(row.locked_at)) return

  const crawlVersion = row.crawl_version || 1
  await updateImport(supabase, importId, {
    locked_at: new Date().toISOString(),
    last_error: null,
    started_at: row.started_at || new Date().toISOString(),
  })

  try {
    // Resolve the business's AI config once per run: every imported page gets
    // an invisible AI-organizing pass before it lands in the Knowledge Base.
    const tidyConfig = await loadTidyConfig(row.business_id)

    const currentPages = await loadCurrentPages(supabase, importId, crawlVersion)
    let pages = currentPages

    if (row.status === 'queued' || row.status === 'crawling' || pages.length === 0) {
      pages = await discoverAndPersistPages(supabase, row, crawlVersion)
    }

    const counters = await processPages(supabase, row, crawlVersion, pages, tidyConfig)
    const deletedCount = await removeDeletedPages(supabase, row, crawlVersion)
    const finalCounts = await countCurrentPages(supabase, importId, crawlVersion)
    const completedAt = new Date()
    const imported = finalCounts.imported + finalCounts.unchanged
    const failed = finalCounts.failed
    const skipped = finalCounts.skipped + deletedCount

    await updateImport(supabase, importId, {
      status: imported > 0 || finalCounts.skipped > 0 ? 'completed' : 'failed',
      pages_discovered: finalCounts.total,
      pages_imported: imported,
      pages_failed: failed,
      pages_skipped: skipped,
      progress_current: finalCounts.total,
      progress_total: finalCounts.total,
      last_error: imported > 0 || finalCounts.skipped > 0 ? null : 'No meaningful website content could be imported.',
      last_crawl_at: completedAt.toISOString(),
      completed_at: completedAt.toISOString(),
      locked_at: null,
    })

    if (counters.failed > 0) {
      console.warn(`[website-import] completed with ${counters.failed} page failures for import ${importId}`)
    }
  } catch (error) {
    await updateImport(supabase, importId, {
      status: 'failed',
      last_error: sanitizeCrawlerError(error),
      locked_at: null,
      completed_at: new Date().toISOString(),
    })
  }
}

async function discoverAndPersistPages(
  supabase: SupabaseClient,
  row: WebsiteImportRow,
  crawlVersion: number
): Promise<WebsiteImportPageRow[]> {
  await updateImport(supabase, row.id, {
    status: 'crawling',
    progress_current: 0,
    progress_total: 0,
    locked_at: new Date().toISOString(),
  })

  const discovery = await discoverWebsite(row.source_url)
  const now = new Date().toISOString()
  const pages = discovery.pages

  await updateImport(supabase, row.id, {
    normalized_url: discovery.normalizedUrl,
    root_url: discovery.rootUrl,
    root_hostname: discovery.rootHostname,
    sitemap_url: discovery.sitemapUrl,
    pages_discovered: pages.length,
    progress_total: pages.length,
    status: 'processing',
    locked_at: now,
  })

  for (const batch of chunks(pages, 100)) {
    const { error } = await supabase.from('website_knowledge_pages').upsert(
      batch.map((page) => ({
        import_id: row.id,
        business_id: row.business_id,
        url: page.url,
        canonical_url: page.canonicalUrl || null,
        status: 'discovered',
        skipped_reason: null,
        error_message: null,
        last_seen_at: now,
        crawl_version: crawlVersion,
      })),
      { onConflict: 'import_id,url' }
    )
    if (error) throw new Error(error.message)
  }

  return loadCurrentPages(supabase, row.id, crawlVersion)
}

async function processPages(
  supabase: SupabaseClient,
  row: WebsiteImportRow,
  crawlVersion: number,
  pages: WebsiteImportPageRow[],
  tidyConfig: AiConfig | null
): Promise<ProcessCounters> {
  await updateImport(supabase, row.id, { status: 'processing', locked_at: new Date().toISOString() })

  const fetcher = new WebsiteImportFetcher()
  const seenContentHashes = new Set(
    pages
      .filter((page) => ['imported', 'unchanged'].includes(page.status) && page.content_hash)
      .map((page) => page.content_hash as string)
  )
  const pending = pages.filter((page) => !TERMINAL_PAGE_STATUSES.has(page.status))
  const counters: ProcessCounters = {
    processed: pages.length - pending.length,
    imported: pages.filter((page) => ['imported', 'unchanged'].includes(page.status)).length,
    failed: pages.filter((page) => page.status === 'failed').length,
    skipped: pages.filter((page) => page.status === 'skipped').length,
  }

  await updateImport(supabase, row.id, {
    progress_current: counters.processed,
    progress_total: pages.length,
  })

  const queue = [...pending]
  const concurrency = websiteImportConcurrency()
  const workers = Array.from({ length: concurrency }, async () => {
    while (queue.length > 0) {
      const page = queue.shift()
      if (!page) break
      await processOnePage(supabase, row, crawlVersion, page, fetcher, seenContentHashes, counters, pages.length, tidyConfig)
    }
  })

  await Promise.all(workers)
  return counters
}

async function processOnePage(
  supabase: SupabaseClient,
  row: WebsiteImportRow,
  crawlVersion: number,
  page: WebsiteImportPageRow,
  fetcher: WebsiteImportFetcher,
  seenContentHashes: Set<string>,
  counters: ProcessCounters,
  total: number,
  tidyConfig: AiConfig | null
) {
  const now = new Date().toISOString()
  await updatePage(supabase, page.id, {
    status: 'processing',
    error_message: null,
    skipped_reason: null,
    last_seen_at: now,
    crawl_version: crawlVersion,
  })

  try {
    const response = await fetcher.fetchText(page.url, { rootUrl: row.root_url })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    if (!isHtmlContentType(response.contentType)) {
      await markSkipped(supabase, row, page, counters, total, 'Unsupported content type', {
        http_status: response.status,
        content_type: response.contentType,
      })
      return
    }

    const extracted = extractCleanContent(response.text, response.url)
    if (!isMeaningfulContent(extracted.text, extracted.wordCount)) {
      await markSkipped(supabase, row, page, counters, total, 'No meaningful page content found', {
        http_status: response.status,
        content_type: response.contentType,
        page_title: extracted.title,
        text_content: extracted.text,
        metadata: extracted.metadata,
      })
      return
    }

    const hash = contentHash(extracted.text)
    if (seenContentHashes.has(hash)) {
      if (page.knowledge_document_id) await deleteImportedDocument(supabase, row.business_id, page.knowledge_document_id)
      await markSkipped(supabase, row, page, counters, total, 'Duplicate page content', {
        http_status: response.status,
        content_type: response.contentType,
        page_title: extracted.title,
        canonical_url: extracted.canonicalUrl,
        content_hash: hash,
        text_content: extracted.text,
        metadata: extracted.metadata,
        structured_data: { duplicate: true },
        knowledge_document_id: null,
      })
      return
    }

    const processed = analyzeExtractedPage(extracted)
    const metadata = {
      ...extracted.metadata,
      ...processed.metadata,
      source_url: response.url,
      imported_at: now,
      crawl_version: crawlVersion,
      knowledge_format_version: KNOWLEDGE_FORMAT_VERSION,
    }

    const existingFormatVersion = Number(
      (page.metadata as Record<string, unknown> | null)?.knowledge_format_version || 0
    )
    if (
      page.content_hash === hash &&
      page.knowledge_document_id &&
      existingFormatVersion === KNOWLEDGE_FORMAT_VERSION
    ) {
      seenContentHashes.add(hash)
      await supabase
        .from('ai_knowledge_documents')
        .update({
          source_hash: hash,
          source_metadata: metadata,
          crawl_version: crawlVersion,
          updated_at: now,
        })
        .eq('id', page.knowledge_document_id)
        .eq('business_id', row.business_id)
        .eq('source_type', 'website_import')
      await updatePage(supabase, page.id, {
        status: 'unchanged',
        canonical_url: extracted.canonicalUrl,
        page_title: processed.title,
        page_type: processed.pageType,
        content_hash: hash,
        text_content: extracted.text,
        metadata,
        structured_data: processed as unknown as JsonObject,
        http_status: response.status,
        content_type: response.contentType,
        imported_at: page.imported_at || now,
        error_message: null,
        skipped_reason: null,
      })
      counters.imported += 1
      await bumpProgress(supabase, row.id, counters, total)
      return
    }

    seenContentHashes.add(hash)
    await updateImport(supabase, row.id, { status: 'importing', locked_at: now })

    // Invisible AI tidy pass: reorganize the raw scrape into a clean brief so
    // the Knowledge Base reads neatly. Best-effort — on any failure the
    // deterministic raw content is stored instead.
    const containsInventoryFacts =
      processed.pageType === 'property' || processed.propertyInformation.length > 0
    const organizedContent = containsInventoryFacts
      ? null
      : await tidyWebsitePageContent({
          config: tidyConfig,
          pageUrl: response.url,
          pageTitle: processed.title,
          rawText: extracted.text,
        })
    const pageMetadata = { ...metadata, ai_tidied: Boolean(organizedContent) }

    const content = buildKnowledgeDocumentContent({
      url: response.url,
      extracted,
      processed,
      importedAt: now,
      crawlVersion,
      organizedContent,
    })
    const documentId = await upsertKnowledgeDocument(supabase, row, page, {
      title: `Website: ${processed.title}`,
      content,
      sourceUrl: response.url,
      sourceHash: hash,
      metadata: pageMetadata,
      crawlVersion,
      importedAt: now,
    })
    await reindexDocument(documentId, row.business_id, content)

    await updatePage(supabase, page.id, {
      status: 'imported',
      canonical_url: extracted.canonicalUrl,
      page_title: processed.title,
      page_type: processed.pageType,
      content_hash: hash,
      text_content: extracted.text,
      metadata: pageMetadata,
      structured_data: processed as unknown as JsonObject,
      knowledge_document_id: documentId,
      http_status: response.status,
      content_type: response.contentType,
      imported_at: now,
      error_message: null,
      skipped_reason: null,
    })
    counters.imported += 1
    await bumpProgress(supabase, row.id, counters, total)
  } catch (error) {
    await updatePage(supabase, page.id, {
      status: 'failed',
      error_message: sanitizeCrawlerError(error),
      skipped_reason: null,
    })
    counters.failed += 1
    await bumpProgress(supabase, row.id, counters, total)
  }
}

async function upsertKnowledgeDocument(
  supabase: SupabaseClient,
  row: WebsiteImportRow,
  page: WebsiteImportPageRow,
  doc: {
    title: string
    content: string
    sourceUrl: string
    sourceHash: string
    metadata: JsonObject
    crawlVersion: number
    importedAt: string
  }
): Promise<string> {
  let existingId = page.knowledge_document_id

  if (existingId) {
    const { data } = await supabase
      .from('ai_knowledge_documents')
      .select('id')
      .eq('id', existingId)
      .eq('business_id', row.business_id)
      .maybeSingle()
    if (!data) existingId = null
  }

  if (!existingId) {
    const { data } = await supabase
      .from('ai_knowledge_documents')
      .select('id')
      .eq('business_id', row.business_id)
      .eq('source_type', 'website_import')
      .eq('source_url', doc.sourceUrl)
      .limit(1)
      .maybeSingle()
    existingId = (data as { id?: string } | null)?.id || null
  }

  if (existingId) {
    const { data, error } = await supabase
      .from('ai_knowledge_documents')
      .update({
        title: doc.title,
        content: doc.content,
        source_url: doc.sourceUrl,
        source_hash: doc.sourceHash,
        source_metadata: doc.metadata,
        website_import_id: row.id,
        crawl_version: doc.crawlVersion,
        imported_at: doc.importedAt,
        updated_at: doc.importedAt,
      })
      .eq('id', existingId)
      .eq('business_id', row.business_id)
      .select('id')
      .single()
    if (error) throw new Error(error.message)
    return (data as { id: string }).id
  }

  const { data, error } = await supabase
    .from('ai_knowledge_documents')
    .insert({
      business_id: row.business_id,
      created_by: row.created_by,
      title: doc.title,
      content: doc.content,
      source_type: 'website_import',
      source_url: doc.sourceUrl,
      source_hash: doc.sourceHash,
      source_metadata: doc.metadata,
      website_import_id: row.id,
      crawl_version: doc.crawlVersion,
      imported_at: doc.importedAt,
    })
    .select('id')
    .single()

  if (error) throw new Error(error.message)
  return (data as { id: string }).id
}

async function removeDeletedPages(supabase: SupabaseClient, row: WebsiteImportRow, crawlVersion: number): Promise<number> {
  const { data, error } = await supabase
    .from('website_knowledge_pages')
    .select('id, knowledge_document_id')
    .eq('import_id', row.id)
    .lt('crawl_version', crawlVersion)
    .neq('status', 'deleted')

  if (error) throw new Error(error.message)

  let deleted = 0
  for (const page of (data || []) as Array<{ id: string; knowledge_document_id: string | null }>) {
    if (page.knowledge_document_id) await deleteImportedDocument(supabase, row.business_id, page.knowledge_document_id)
    await updatePage(supabase, page.id, {
      status: 'deleted',
      knowledge_document_id: null,
      skipped_reason: 'Page no longer discovered on website',
      error_message: null,
    })
    deleted += 1
  }
  return deleted
}

async function deleteImportedDocument(supabase: SupabaseClient, businessId: string, documentId: string) {
  await supabase
    .from('ai_knowledge_documents')
    .delete()
    .eq('id', documentId)
    .eq('business_id', businessId)
    .eq('source_type', 'website_import')
}

async function markSkipped(
  supabase: SupabaseClient,
  row: WebsiteImportRow,
  page: WebsiteImportPageRow,
  counters: ProcessCounters,
  total: number,
  reason: string,
  updates: JsonObject = {}
) {
  if (page.knowledge_document_id) await deleteImportedDocument(supabase, row.business_id, page.knowledge_document_id)
  await updatePage(supabase, page.id, {
    ...updates,
    status: 'skipped',
    skipped_reason: reason,
    error_message: null,
    knowledge_document_id: null,
  })
  counters.skipped += 1
  await bumpProgress(supabase, row.id, counters, total)
}

async function bumpProgress(supabase: SupabaseClient, importId: string, counters: ProcessCounters, total: number) {
  counters.processed += 1
  await updateImport(supabase, importId, {
    status: 'processing',
    progress_current: counters.processed,
    progress_total: total,
    pages_imported: counters.imported,
    pages_failed: counters.failed,
    pages_skipped: counters.skipped,
    locked_at: new Date().toISOString(),
  })
}

function isMeaningfulContent(text: string, wordCount: number): boolean {
  if (!text.trim()) return false
  if (wordCount >= MIN_MEANINGFUL_WORDS) return true
  return /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?\d[\d\s().-]{7,}\d)/i.test(text)
}

async function loadImport(supabase: SupabaseClient, importId: string): Promise<WebsiteImportRow | null> {
  const { data, error } = await supabase.from('website_knowledge_imports').select('*').eq('id', importId).maybeSingle()
  if (error) {
    console.error('[website-import] failed to load import:', error.message)
    return null
  }
  return data as WebsiteImportRow | null
}

async function loadCurrentPages(supabase: SupabaseClient, importId: string, crawlVersion: number): Promise<WebsiteImportPageRow[]> {
  const { data, error } = await supabase
    .from('website_knowledge_pages')
    .select('*')
    .eq('import_id', importId)
    .eq('crawl_version', crawlVersion)
    .order('url', { ascending: true })

  if (error) throw new Error(error.message)
  return (data || []) as WebsiteImportPageRow[]
}

async function countCurrentPages(supabase: SupabaseClient, importId: string, crawlVersion: number) {
  const pages = await loadCurrentPages(supabase, importId, crawlVersion)
  return {
    total: pages.length,
    imported: pages.filter((page) => page.status === 'imported').length,
    unchanged: pages.filter((page) => page.status === 'unchanged').length,
    failed: pages.filter((page) => page.status === 'failed').length,
    skipped: pages.filter((page) => page.status === 'skipped').length,
  }
}

async function updateImport(supabase: SupabaseClient, importId: string, updates: JsonObject) {
  const { error } = await supabase
    .from('website_knowledge_imports')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', importId)
  if (error) throw new Error(error.message)
}

async function updatePage(supabase: SupabaseClient, pageId: string, updates: JsonObject) {
  const { error } = await supabase.from('website_knowledge_pages').update(updates).eq('id', pageId)
  if (error) throw new Error(error.message)
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size))
  }
  return result
}
