/**
 * Website Knowledge Import API.
 *
 * POST /api/ai/website-import          → Start a new import
 * GET  /api/ai/website-import          → Get current status
 * DELETE /api/ai/website-import        → Delete all imported knowledge
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { startWebsiteImport } from '@/lib/website-import/crawler'
import { validateWebsiteUrl } from '@/lib/website-import/url-utils'
import { WebsiteImportError } from '@/lib/website-import/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * GET — Returns the current import configuration and latest job status.
 */
export async function GET() {
  const auth = await requirePermission('ai_agent', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Get config.
  const { data: config } = await supabase
    .from('website_import_config')
    .select('*')
    .eq('business_id', auth.businessId)
    .maybeSingle()

  // Get the latest job.
  const { data: latestJob } = await supabase
    .from('website_import_jobs')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  // Get page counts.
  let pageStats = { total: 0, imported: 0, failed: 0, skipped: 0, pending: 0 }
  if (latestJob) {
    const jobId = (latestJob as { id: string }).id
    const { data: allPages } = await supabase
      .from('website_import_pages')
      .select('status')
      .eq('job_id', jobId)

    if (allPages) {
      pageStats.total = allPages.length
      for (const p of allPages as Array<{ status: string }>) {
        if (p.status === 'imported') pageStats.imported++
        else if (p.status === 'failed') pageStats.failed++
        else if (p.status === 'skipped') pageStats.skipped++
        else if (p.status === 'pending' || p.status === 'crawled' || p.status === 'processed') pageStats.pending++
      }
    }
  }

  // Get recent pages.
  let recentPages: Array<{
    url: string
    title: string | null
    page_type: string | null
    status: string
    error_message: string | null
  }> = []
  if (latestJob) {
    const { data: pages } = await supabase
      .from('website_import_pages')
      .select('url, title, page_type, status, error_message')
      .eq('job_id', (latestJob as { id: string }).id)
      .order('status', { ascending: false })
      .limit(20)

    recentPages = (pages || []) as typeof recentPages
  }

  return NextResponse.json({
    config: config || null,
    job: latestJob || null,
    pages: pageStats,
    recentPages,
  })
}

/**
 * POST — Start a new website import.
 */
export async function POST(request: NextRequest) {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  let body: { website_url?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const websiteUrl = (body.website_url || '').trim()
  if (!websiteUrl) {
    return NextResponse.json({ error: 'Website URL is required' }, { status: 400 })
  }

  // Validate the URL.
  try {
    validateWebsiteUrl(websiteUrl)
  } catch {
    return NextResponse.json({ error: 'Invalid website URL. Please enter a valid URL like https://example.com' }, { status: 400 })
  }

  // Check if there's already a job running.
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: runningJobs } = await supabase
    .from('website_import_jobs')
    .select('id, status')
    .eq('business_id', auth.businessId)
    .in('status', ['queued', 'crawling', 'processing', 'importing'])
    .limit(1)

  if (runningJobs && runningJobs.length > 0) {
    return NextResponse.json({
      error: 'An import is already in progress. Please wait for it to complete.',
      existingJob: runningJobs[0],
    }, { status: 409 })
  }

  try {
    const job = await startWebsiteImport(auth.businessId, websiteUrl, auth.userId)
    return NextResponse.json({ job }, { status: 201 })
  } catch (err) {
    if (err instanceof WebsiteImportError) {
      return NextResponse.json({ error: err.message }, { status: 400 })
    }
    console.error('[website-import] failed to start import:', err)
    return NextResponse.json({
      error: 'Failed to start website import. Please check the URL and try again.',
    }, { status: 500 })
  }
}

/**
 * DELETE — Remove all imported website knowledge.
 */
export async function DELETE() {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Find all knowledge documents created from website imports.
  const { data: importedPages } = await supabase
    .from('website_import_pages')
    .select('knowledge_document_id')
    .eq('business_id', auth.businessId)
    .not('knowledge_document_id', 'is', null)

  if (importedPages) {
    const docIds = (importedPages as Array<{ knowledge_document_id: string }>)
      .map((p) => p.knowledge_document_id)
      .filter(Boolean)

    if (docIds.length > 0) {
      // Delete the knowledge documents (chunks cascade via FK).
      await supabase
        .from('ai_knowledge_documents')
        .delete()
        .in('id', docIds)
        .eq('business_id', auth.businessId)
    }
  }

  // Clean up import records.
  await supabase.from('website_import_pages').delete().eq('business_id', auth.businessId)
  await supabase.from('website_import_jobs').delete().eq('business_id', auth.businessId)

  return NextResponse.json({ success: true })
}
