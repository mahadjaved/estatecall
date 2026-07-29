/**
 * GET /api/ai/website-import/status
 *
 * Lightweight polling endpoint for tracking import progress.
 * Returns current job status and progress counts.
 */

import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePermission('ai_agent', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Get the latest job.
  const { data: latestJob } = await supabase
    .from('website_import_jobs')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!latestJob) {
    return NextResponse.json({ job: null, pages: null, active: false })
  }

  const job = latestJob as Record<string, unknown>
  const isActive = ['queued', 'crawling', 'processing', 'importing'].includes(job.status as string)

  // Get page counts.
  const { data: allPages } = await supabase
    .from('website_import_pages')
    .select('status')
    .eq('job_id', job.id as string)

  const pages = { total: 0, imported: 0, failed: 0, skipped: 0, pending: 0 }
  if (allPages) {
    pages.total = allPages.length
    for (const p of allPages as Array<{ status: string }>) {
      switch (p.status) {
        case 'imported': pages.imported++; break
        case 'failed': pages.failed++; break
        case 'skipped': pages.skipped++; break
        default: pages.pending++; break
      }
    }
  }

  return NextResponse.json({
    job: latestJob,
    pages,
    active: isActive,
  })
}
