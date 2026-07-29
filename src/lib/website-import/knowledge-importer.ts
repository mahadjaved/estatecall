/**
 * Knowledge base importer.
 *
 * Bridges the website import pipeline with the existing AI knowledge system.
 * Creates and manages ai_knowledge_documents entries so imported website
 * content flows directly into the AI retrieval system.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import { reindexDocument } from '@/lib/ai/knowledge'
import type { WebsiteImportPage } from './types'

/**
 * Import a single processed page into the AI knowledge base.
 * Creates or updates a knowledge document for the page.
 * Returns the knowledge document ID on success.
 *
 * Uses the page title as a stable identifier so re-imports update the same
 * document rather than creating duplicates.
 */
export async function importPageToKnowledge(
  businessId: string,
  page: WebsiteImportPage
): Promise<string | null> {
  const supabase = createServiceClient()
  if (!supabase) return null

  const content = page.extracted_content
  if (!content) return null

  const title = page.title || `Website: ${extractPath(page.url)}`

  // Try to find an existing knowledge document with the same title for this business.
  // This ensures re-imports update rather than duplicate.
  const { data: existing } = await supabase
    .from('ai_knowledge_documents')
    .select('id, title')
    .eq('business_id', businessId)
    .eq('title', title)
    .maybeSingle()

  let documentId: string

  if (existing) {
    documentId = (existing as { id: string }).id
    await supabase
      .from('ai_knowledge_documents')
      .update({
        content,
        updated_at: new Date().toISOString(),
      })
      .eq('id', documentId)
  } else {
    // Create a new document.
    const { data: newDoc, error } = await supabase
      .from('ai_knowledge_documents')
      .insert({
        business_id: businessId,
        title,
        content,
      })
      .select('id')
      .single()

    if (error) {
      console.error('[website-import] failed to create knowledge document:', error.message)
      return null
    }

    documentId = (newDoc as { id: string }).id
  }

  // Re-index the document content into chunks for retrieval.
  await reindexDocument(documentId, businessId, content)

  return documentId
}

/**
 * Remove stale knowledge entries for pages that no longer exist on the website.
 * Called during re-import to clean up deleted pages.
 */
export async function removeStaleKnowledgeEntries(
  businessId: string,
  currentJobId: string
): Promise<number> {
  const supabase = createServiceClient()
  if (!supabase) return 0

  // Get all imported pages from the current job (these are the pages we want to keep).
  const { data: currentPages } = await supabase
    .from('website_import_pages')
    .select('title')
    .eq('job_id', currentJobId)
    .eq('status', 'imported')

  if (!currentPages || currentPages.length === 0) return 0

  const currentTitles = new Set(
    currentPages.map((p) => (p as { title: string }).title).filter(Boolean)
  )

  // Find pages from previous jobs that were imported.
  const { data: previousPages } = await supabase
    .from('website_import_pages')
    .select('id, title, knowledge_document_id')
    .eq('business_id', businessId)
    .eq('status', 'imported')
    .neq('job_id', currentJobId)
    .not('knowledge_document_id', 'is', null)

  if (!previousPages || previousPages.length === 0) return 0

  let removed = 0

  for (const page of previousPages) {
    const p = page as { id: string; title: string | null; knowledge_document_id: string | null }
    // If this page's title is not in the current set, it's been removed from the site.
    if (p.title && !currentTitles.has(p.title) && p.knowledge_document_id) {
      // Remove the knowledge document (chunks cascade via FK).
      await supabase
        .from('ai_knowledge_documents')
        .delete()
        .eq('id', p.knowledge_document_id)
        .eq('business_id', businessId)

      // Mark the old page as no longer imported.
      await supabase
        .from('website_import_pages')
        .update({ status: 'skipped', error_message: 'Page no longer found on website' })
        .eq('id', p.id)

      removed++
    }
  }

  return removed
}

function extractPath(url: string): string {
  try {
    return new URL(url).pathname || '/'
  } catch {
    return url
  }
}
