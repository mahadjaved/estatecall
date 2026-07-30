import { after, NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { normalizeWebsiteUrl, rootFromUrl, sanitizeCrawlerError } from '@/lib/website-import/url'
import type { WebsiteImportRow, WebsiteImportSchedule } from '@/lib/website-import/types'
import { isFreshLock, isImportRunning, nextCrawlAt, runWebsiteImportJob } from '@/lib/website-import/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SCHEDULES: WebsiteImportSchedule[] = ['manual', 'daily', 'weekly', 'monthly']

export async function GET() {
  const auth = await requirePermission('ai_agent', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('website_knowledge_imports')
    .select('*')
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ import: null })

  const row = data as WebsiteImportRow
  const { data: recentPages } = await supabase
    .from('website_knowledge_pages')
    .select('url, status, page_title, skipped_reason, error_message, imported_at')
    .eq('import_id', row.id)
    .eq('crawl_version', row.crawl_version)
    .order('imported_at', { ascending: false, nullsFirst: false })
    .limit(12)

  return NextResponse.json({
    import: {
      ...row,
      is_stale: isImportRunning(row.status) && !isFreshLock(row.locked_at),
      recent_pages: recentPages || [],
    },
  })
}

export async function POST(request: NextRequest) {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  let body: { url?: string; schedule?: WebsiteImportSchedule }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  try {
    const normalizedUrl = normalizeWebsiteUrl(body.url || '')
    const rootUrl = rootFromUrl(normalizedUrl)
    const schedule = normalizeSchedule(body.schedule)

    const { data: existing, error: loadError } = await supabase
      .from('website_knowledge_imports')
      .select('*')
      .eq('business_id', auth.businessId)
      .maybeSingle()

    if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 })

    const current = existing as WebsiteImportRow | null
    if (current && isImportRunning(current.status) && isFreshLock(current.locked_at)) {
      return NextResponse.json({ error: 'A website import is already running.' }, { status: 409 })
    }

    const nextVersion = (current?.crawl_version || 0) + 1
    const payload = {
      business_id: auth.businessId,
      created_by: auth.userId,
      source_url: normalizedUrl,
      normalized_url: normalizedUrl,
      root_url: rootUrl,
      root_hostname: new URL(rootUrl).hostname,
      sitemap_url: null,
      status: 'queued',
      schedule: schedule || current?.schedule || 'manual',
      crawl_version: nextVersion,
      pages_discovered: 0,
      pages_imported: 0,
      pages_failed: 0,
      pages_skipped: 0,
      progress_current: 0,
      progress_total: 0,
      last_error: null,
      started_at: null,
      completed_at: null,
      locked_at: null,
      next_crawl_at: null,
      updated_at: new Date().toISOString(),
    }

    const query = current
      ? supabase.from('website_knowledge_imports').update(payload).eq('id', current.id)
      : supabase.from('website_knowledge_imports').insert(payload)

    const { data, error } = await query.select('*').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const importRow = data as WebsiteImportRow
    after(async () => {
      await runWebsiteImportJob(importRow.id)
    })

    return NextResponse.json({ import: importRow }, { status: 202 })
  } catch (error) {
    return NextResponse.json({ error: sanitizeCrawlerError(error) }, { status: 400 })
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  let body: { schedule?: WebsiteImportSchedule }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const schedule = normalizeSchedule(body.schedule)
  if (!schedule) return NextResponse.json({ error: 'Choose a valid refresh schedule.' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: existing, error: loadError } = await supabase
    .from('website_knowledge_imports')
    .select('*')
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 })
  if (!existing) return NextResponse.json({ error: 'Import a website before enabling automatic refresh.' }, { status: 404 })

  const row = existing as WebsiteImportRow
  const next = schedule === 'manual' ? null : nextCrawlAt(schedule, row.last_crawl_at ? new Date(row.last_crawl_at) : new Date())
  const { data, error } = await supabase
    .from('website_knowledge_imports')
    .update({ schedule, next_crawl_at: next, updated_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('business_id', auth.businessId)
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ import: data })
}

function normalizeSchedule(value: unknown): WebsiteImportSchedule | null {
  if (!value) return null
  return SCHEDULES.includes(value as WebsiteImportSchedule) ? (value as WebsiteImportSchedule) : null
}
