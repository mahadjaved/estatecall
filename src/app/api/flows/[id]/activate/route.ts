/**
 * POST /api/flows/[id]/activate — flip a flow live, or pause it.
 *
 * Activation is a separate endpoint from PATCH because it is the one
 * transition that must never happen with a broken graph: an active flow
 * with a dangling edge produces a failed run on every single trigger,
 * and the author usually only notices by reading the run log. So this
 * route re-validates the whole graph server-side and refuses with the
 * issue list rather than trusting the builder's client-side panel.
 *
 * Body: `{ "active": true | false }`.
 */

import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { validateFlow, hasBlockingIssues } from '@/lib/flows/validate'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await requirePermission('flows', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const body = (await request.json().catch(() => null)) as { active?: unknown } | null
  const active = body?.active !== false

  const { data: flow } = await supabase
    .from('flows')
    .select('*')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!flow) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

  if (!active) {
    const { error } = await supabase
      .from('flows')
      .update({ status: 'draft' })
      .eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, status: 'draft' })
  }

  const { data: nodes } = await supabase.from('flow_nodes').select('*').eq('flow_id', id)
  const nodeRows = (nodes as any[]) || []

  const issues = validateFlow({
    name: (flow as any).name,
    trigger_type: (flow as any).trigger_type,
    trigger_config: (flow as any).trigger_config,
    entry_node_key: (flow as any).entry_node_key,
    nodes: nodeRows.map((n) => ({ node_key: n.node_key, node_type: n.node_type, config: n.config })),
  })

  if (hasBlockingIssues(issues)) {
    return NextResponse.json(
      { error: 'This flow cannot go live until these are fixed', issues },
      { status: 400 }
    )
  }

  const { error } = await supabase.from('flows').update({ status: 'active' }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true, status: 'active', issues })
}
