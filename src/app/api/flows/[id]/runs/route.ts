import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: flow } = await supabase.from('flows').select('id').eq('id', id).eq('business_id', auth.businessId).maybeSingle()
  if (!flow) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data, error } = await supabase
    .from('flow_runs')
    .select('*, contacts(name, phone_number)')
    .eq('flow_id', id)
    .eq('business_id', auth.businessId)
    .order('started_at', { ascending: false })
    .limit(100)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const runs = data || []

  // Attach each run's event timeline so the UI can expand a run inline
  // instead of firing a request per row.
  const runIds = runs.map((run: any) => run.id)
  let eventsByRun: Record<string, unknown[]> = {}

  if (runIds.length > 0) {
    const { data: events } = await supabase
      .from('flow_run_events')
      .select('id, flow_run_id, event_type, node_key, payload, created_at')
      .in('flow_run_id', runIds)
      .order('created_at', { ascending: true })

    eventsByRun = (events || []).reduce((acc: Record<string, unknown[]>, event: any) => {
      ;(acc[event.flow_run_id] ||= []).push(event)
      return acc
    }, {})
  }

  return NextResponse.json({
    runs: runs.map((run: any) => {
      const contact = Array.isArray(run.contacts) ? run.contacts[0] : run.contacts
      return {
        ...run,
        contacts: undefined,
        contact_name: contact?.name ?? null,
        contact_phone: contact?.phone_number ?? null,
        events: eventsByRun[run.id] || [],
      }
    }),
  })
}
