/**
 * Website crawler orchestrator.
 *
 * Coordinates the entire crawl process: URL validation, sitemap discovery,
 * page discovery, content extraction, and processing. Updates the database
 * throughout to provide progress tracking.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import { validateWebsiteUrl, normalizeUrl, shouldCrawlUrl } from './url-utils'
import { fetchPage, fetchRobotsTxt } from './fetcher'
import { discoverSitemap, extractLinksFromHtml } from './sitemap-discovery'
import { extractContent } from './content-extractor'
import { processPageContent, formatForKnowledge } from './content-processor'
import { hashContent } from './url-utils'
import { importPageToKnowledge, removeStaleKnowledgeEntries } from './knowledge-importer'
import type { ImportJobStatus, PageStatus, WebsiteImportJob, WebsiteImportPage } from './types'

/** Maximum pages to discover in a single crawl. */
const MAX_PAGES = 200

/** Maximum pages to actually crawl for content. */
const MAX_CRAWL_PAGES = 100

/**
 * Start a new website import job.
 */
export async function startWebsiteImport(
  businessId: string,
  websiteUrl: string,
  userId: string
): Promise<WebsiteImportJob> {
  const supabase = createServiceClient()
  if (!supabase) throw new Error('Database not configured')

  // Validate and normalize the URL.
  const validated = validateWebsiteUrl(websiteUrl)

  // Create the job record.
  const { data: job, error } = await supabase
    .from('website_import_jobs')
    .insert({
      business_id: businessId,
      website_url: validated.normalized,
      status: 'queued',
      created_by: userId,
    })
    .select('*')
    .single()

  if (error) throw new Error(`Failed to create import job: ${error.message}`)

  // Update or create the config.
  const { data: existingConfig } = await supabase
    .from('website_import_config')
    .select('*')
    .eq('business_id', businessId)
    .maybeSingle()

  if (existingConfig) {
    await supabase
      .from('website_import_config')
      .update({
        website_url: validated.normalized,
        updated_at: new Date().toISOString(),
      })
      .eq('business_id', businessId)
  } else {
    await supabase
      .from('website_import_config')
      .insert({
        business_id: businessId,
        website_url: validated.normalized,
      })
  }

  // Start the crawl in the background.
  void runCrawlPipeline(job.id, businessId, validated.normalized)

  return job as WebsiteImportJob
}

/**
 * Main crawl pipeline. Runs asynchronously.
 */
async function runCrawlPipeline(jobId: string, businessId: string, websiteUrl: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  try {
    // Mark as crawling.
    await updateJobStatus(jobId, 'crawling')

    // Fetch robots.txt for politeness.
    const disallowedPaths = await fetchRobotsTxt(websiteUrl)

    // Discover pages via sitemap or crawling.
    let discoveredUrls: string[] = []

    // Try sitemap first.
    discoveredUrls = await discoverSitemap(websiteUrl)

    // If no sitemap or too few pages, crawl from homepage.
    if (discoveredUrls.length < 5) {
      discoveredUrls = await discoverPagesByCrawling(websiteUrl, disallowedPaths)
    }

    // Filter and normalize discovered URLs.
    const seen = new Set<string>()
    const validUrls: string[] = []

    for (const url of discoveredUrls) {
      if (!shouldCrawlUrl(websiteUrl, url)) continue
      const normalized = normalizeUrl(url)
      if (seen.has(normalized)) continue
      seen.add(normalized)
      validUrls.push(url)
      if (validUrls.length >= MAX_PAGES) break
    }

    // Add the homepage if not already included.
    if (!validUrls.some((u) => normalizeUrl(u) === normalizeUrl(websiteUrl))) {
      validUrls.unshift(websiteUrl)
    }

    // Record discovered pages.
    const pages: Array<{
      job_id: string
      business_id: string
      url: string
      normalized_url: string
      status: PageStatus
    }> = validUrls.map((url) => ({
      job_id: jobId,
      business_id: businessId,
      url,
      normalized_url: normalizeUrl(url),
      status: 'pending' as PageStatus,
    }))

    if (pages.length > 0) {
      const { error: insertError } = await supabase
        .from('website_import_pages')
        .insert(pages)

      if (insertError) {
        throw new Error(`Failed to record discovered pages: ${insertError.message}`)
      }
    }

    // Update job with discovery count.
    await supabase
      .from('website_import_jobs')
      .update({ pages_discovered: validUrls.length })
      .eq('id', jobId)

    // Move to processing phase.
    await updateJobStatus(jobId, 'processing')

    // Fetch and process each page.
    const pageLimit = Math.min(validUrls.length, MAX_CRAWL_PAGES)
    const pagesToProcess = validUrls.slice(0, pageLimit)

    let processed = 0
    let imported = 0
    let failed = 0
    let skipped = 0

    // Process pages in batches to avoid overwhelming the system.
    const BATCH_SIZE = 5
    for (let i = 0; i < pagesToProcess.length; i += BATCH_SIZE) {
      const batch = pagesToProcess.slice(i, i + BATCH_SIZE)

      await Promise.all(
        batch.map(async (url) => {
          try {
            const result = await processPage(jobId, businessId, url)
            if (result === 'imported') imported++
            else if (result === 'skipped') skipped++
            else if (result === 'failed') failed++
            processed++
          } catch (err) {
            console.error(`[website-import] failed to process ${url}:`, err)
            failed++
            processed++
            await markPageFailed(jobId, url, err instanceof Error ? err.message : 'Unknown error')
          }
        })
      )

      // Update progress.
      await supabase
        .from('website_import_jobs')
        .update({
          pages_processed: processed,
          pages_imported: imported,
          pages_failed: failed,
          pages_skipped: skipped,
        })
        .eq('id', jobId)
    }

    // Mark as importing.
    await updateJobStatus(jobId, 'importing')

    // Import all processed pages to knowledge base.
    const importResult = await importAllPages(jobId, businessId)
    imported = importResult.imported
    failed += importResult.failed

    // Remove stale entries from previous imports.
    await removeStaleKnowledgeEntries(businessId, jobId)

    // Final update.
    await supabase
      .from('website_import_jobs')
      .update({
        pages_imported: imported,
        pages_failed: failed,
      })
      .eq('id', jobId)

    // Mark as completed.
    await updateJobStatus(jobId, 'completed')

    // Update config with last crawl info.
    await supabase
      .from('website_import_config')
      .update({
        last_crawl_at: new Date().toISOString(),
        last_crawl_job_id: jobId,
        total_pages_imported: imported,
        updated_at: new Date().toISOString(),
      })
      .eq('business_id', businessId)
  } catch (err) {
    console.error('[website-import] pipeline error:', err)
    const message = err instanceof Error ? err.message : 'Unknown error'
    await supabase
      .from('website_import_jobs')
      .update({
        status: 'failed',
        error_message: message,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId)
  }
}

/**
 * Discover pages by crawling internal links from the homepage.
 */
async function discoverPagesByCrawling(baseUrl: string, disallowedPaths: string[]): Promise<string[]> {
  const discovered = new Set<string>()
  const queue: string[] = [baseUrl]
  const visited = new Set<string>()

  discovered.add(normalizeUrl(baseUrl))

  while (queue.length > 0 && discovered.size < MAX_PAGES) {
    const url = queue.shift()!
    if (visited.has(url)) continue
    visited.add(url)

    try {
      // Check if this URL is blocked by robots.txt.
      const pathname = new URL(url).pathname
      if (disallowedPaths.some((path) => pathname.startsWith(path))) {
        continue
      }

      const result = await fetchPage(url, { timeoutMs: 10_000 })
      const links = extractLinksFromHtml(result.body, url, new URL(baseUrl).hostname)

      for (const link of links) {
        if (shouldCrawlUrl(baseUrl, link)) {
          const normalized = normalizeUrl(link)
          if (!discovered.has(normalized)) {
            discovered.add(normalized)
            queue.push(link)
          }
        }
      }
    } catch {
      // Skip failed pages during discovery.
    }
  }

  return Array.from(discovered)
}

/**
 * Process a single page: fetch, extract content, analyze, and prepare for import.
 */
async function processPage(jobId: string, businessId: string, url: string): Promise<'imported' | 'skipped' | 'failed'> {
  const supabase = createServiceClient()
  if (!supabase) {
    console.error('[website-import] Supabase client not configured')
    return 'failed'
  }

  try {
    console.log(`[website-import] Processing: ${url}`)

    // Fetch the page.
    const result = await fetchPage(url, { timeoutMs: 15_000 })
    console.log(`[website-import] Fetched ${url}: ${result.body.length} chars, status ${result.status}`)

    // Extract content.
    let extracted
    try {
      extracted = extractContent(result.body)
      console.log(`[website-import] Extracted ${url}: ${extracted.wordCount} words, title: ${extracted.title}`)
    } catch (extractErr) {
      console.error(`[website-import] Content extraction failed for ${url}:`, extractErr)
      await markPageFailed(jobId, url, `Content extraction failed: ${extractErr instanceof Error ? extractErr.message : 'Unknown error'}`)
      return 'failed'
    }

    // Skip pages with insufficient content.
    if (extracted.wordCount < 50) {
      console.log(`[website-import] Skipping ${url}: insufficient content (${extracted.wordCount} words)`)
      await markPageSkipped(jobId, url, `Insufficient content (${extracted.wordCount} words)`)
      return 'skipped'
    }

    // Process the content.
    const processed = processPageContent(url, extracted)
    const formatted = formatForKnowledge(processed, url)
    const contentHash = hashContent(formatted)

    // Check for duplicate content within this job.
    const { data: existingPages } = await supabase
      .from('website_import_pages')
      .select('id, content_hash')
      .eq('business_id', businessId)
      .eq('content_hash', contentHash)
      .neq('normalized_url', normalizeUrl(url))
      .limit(1)

    if (existingPages && existingPages.length > 0) {
      console.log(`[website-import] Skipping ${url}: duplicate content`)
      await markPageSkipped(jobId, url, 'Duplicate content')
      return 'skipped'
    }

    // Update the page record.
    await supabase
      .from('website_import_pages')
      .update({
        title: processed.pageTitle,
        page_type: processed.pageType,
        extracted_content: formatted,
        content_hash: contentHash,
        metadata: {
          cities: processed.cities,
          services: processed.services,
          contactDetails: processed.contactDetails,
          officeHours: processed.officeHours,
          wordCount: extracted.wordCount,
        },
        status: 'processed',
        crawled_at: new Date().toISOString(),
        processed_at: new Date().toISOString(),
      })
      .eq('job_id', jobId)
      .eq('normalized_url', normalizeUrl(url))

    console.log(`[website-import] Successfully processed ${url}`)
    return 'imported'
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to process page'
    console.error(`[website-import] Failed to process ${url}:`, err)
    await markPageFailed(jobId, url, message)
    return 'failed'
  }
}

/**
 * Import all processed pages to the knowledge base.
 */
async function importAllPages(jobId: string, businessId: string): Promise<{ imported: number; failed: number }> {
  const supabase = createServiceClient()
  if (!supabase) return { imported: 0, failed: 0 }

  const { data: pages } = await supabase
    .from('website_import_pages')
    .select('*')
    .eq('job_id', jobId)
    .eq('status', 'processed')

  if (!pages || pages.length === 0) return { imported: 0, failed: 0 }

  let imported = 0
  let failed = 0

  for (const page of pages) {
    try {
      const docId = await importPageToKnowledge(businessId, page as WebsiteImportPage)
      if (docId) {
        await supabase
          .from('website_import_pages')
          .update({
            status: 'imported',
            knowledge_document_id: docId,
            imported_at: new Date().toISOString(),
          })
          .eq('id', (page as { id: string }).id)
        imported++
      } else {
        failed++
      }
    } catch (err) {
      console.error(`[website-import] failed to import page ${(page as { url: string }).url}:`, err)
      failed++
    }
  }

  return { imported, failed }
}

async function updateJobStatus(jobId: string, status: ImportJobStatus): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  const updates: Record<string, unknown> = {
    status,
    updated_at: new Date().toISOString(),
  }

  if (status === 'crawling') updates.started_at = new Date().toISOString()
  if (status === 'completed' || status === 'failed') updates.completed_at = new Date().toISOString()

  await supabase.from('website_import_jobs').update(updates).eq('id', jobId)
}

async function markPageSkipped(jobId: string, url: string, reason: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  await supabase
    .from('website_import_pages')
    .update({
      status: 'skipped',
      error_message: reason,
      crawled_at: new Date().toISOString(),
    })
    .eq('job_id', jobId)
    .eq('normalized_url', normalizeUrl(url))
}

async function markPageFailed(jobId: string, url: string, error: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  await supabase
    .from('website_import_pages')
    .update({
      status: 'failed',
      error_message: error,
      crawled_at: new Date().toISOString(),
    })
    .eq('job_id', jobId)
    .eq('normalized_url', normalizeUrl(url))
}
