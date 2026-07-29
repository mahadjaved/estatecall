/**
 * GET /api/flows/[id]/runs — run history for one flow.
 *
 * Returns each run with its contact and, when `?expand=events` is set,
 * the full append-only event timeline the run-detail drawer renders.
 * Events are fetched for the whole page of runs in one query rather
 * than one per run.
 */

import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PAGE_SIZE = 25

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await requirePermission('flows', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const url = new URL(request.url)
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
  const statusFilter = url.searchParams.get('status')
  const withEvents = url.searchParams.get('expand') === 'events'

  const { data: flow } = await supabase
    .from('flows')
    .select('id, name')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!flow) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

  let query = supabase
    .from('flow_runs')
    .select('*, contacts(id, name, phone_number)', { count: 'exact' })
    .eq('flow_id', id)
    .eq('business_id', auth.businessId)
    .order('started_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)

  if (statusFilter && statusFilter !== 'all') query = query.eq('status', statusFilter)

  const { data, error, count } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const runs = (data as any[]) || []

  let eventsByRun: Record<string, any[]> = {}
  if (withEvents && runs.length > 0) {
    const { data: events } = await supabase
      .from('flow_run_events')
      .select('*')
      .in(
        'flow_run_id',
        runs.map((r) => r.id)
      )
      .order('created_at', { ascending: true })

    eventsByRun = ((events as any[]) || []).reduce<Record<string, any[]>>((acc, ev) => {
      ;(acc[ev.flow_run_id] ||= []).push(ev)
      return acc
    }, {})
  }

  return NextResponse.json({
    flow,
    runs: runs.map((r) => ({ ...r, events: eventsByRun[r.id] ?? undefined })),
    total: count ?? runs.length,
    page,
    page_size: PAGE_SIZE,
  })
}
