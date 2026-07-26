import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canEditOperationalData } from '@/lib/business/access'
import { validateFlowForActivation } from '@/lib/flows/validate'
import type { FlowNodeRow } from '@/lib/flows/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canEditOperationalData(auth.role)) return NextResponse.json({ error: 'Insufficient role' }, { status: 403 })

  const body = await request.json().catch(() => null) as { status?: 'draft' | 'active' | 'archived' } | null
  const status = body?.status
  if (!status || !['draft', 'active', 'archived'].includes(status)) {
    return NextResponse.json({ error: "status must be one of 'draft', 'active', or 'archived'" }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: flow } = await supabase.from('flows').select('*').eq('id', id).eq('business_id', auth.businessId).maybeSingle()
  if (!flow) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (status === 'active') {
    const { data: nodes } = await supabase.from('flow_nodes').select('*').eq('flow_id', id)
    const issues = validateFlowForActivation(
      {
        name: flow.name,
        trigger_type: flow.trigger_type,
        trigger_config: flow.trigger_config || {},
        entry_node_id: flow.entry_node_id,
      },
      (nodes || []) as FlowNodeRow[]
    )
    const blockers = issues.filter((issue) => issue.severity === 'error')
    if (blockers.length > 0) {
      return NextResponse.json({ error: 'Cannot activate flow — fix the issues below first.', issues }, { status: 422 })
    }
  }

  const { data: updated, error } = await supabase
    .from('flows')
    .update({ status })
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ flow: updated })
}
