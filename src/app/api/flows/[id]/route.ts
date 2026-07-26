import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canEditOperationalData } from '@/lib/business/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function loadOwnedFlow(id: string) {
  const auth = await getAuthedBusiness()
  if (!auth) return { auth: null, flow: null, error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const supabase = createServiceClient()
  if (!supabase) return { auth, flow: null, error: NextResponse.json({ error: 'Database not configured' }, { status: 503 }) }
  const { data: flow, error } = await supabase.from('flows').select('*').eq('id', id).eq('business_id', auth.businessId).maybeSingle()
  if (error) return { auth, flow: null, error: NextResponse.json({ error: error.message }, { status: 500 }) }
  if (!flow) return { auth, flow: null, error: NextResponse.json({ error: 'Not found' }, { status: 404 }) }
  return { auth, flow, error: null }
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const guard = await loadOwnedFlow(id)
  if (guard.error) return guard.error
  const supabase = createServiceClient()!
  const { data: nodes, error } = await supabase
    .from('flow_nodes')
    .select('*')
    .eq('flow_id', id)
    .order('created_at', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ flow: guard.flow, nodes: nodes || [] })
}

interface PutBody {
  name?: string
  description?: string | null
  trigger_type?: 'keyword' | 'first_inbound_message' | 'manual'
  trigger_config?: Record<string, unknown>
  entry_node_id?: string | null
  fallback_policy?: Record<string, unknown>
  nodes?: Array<{ node_key: string; node_type: string; config: Record<string, unknown>; position_x?: number; position_y?: number }>
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const guard = await loadOwnedFlow(id)
  if (guard.error) return guard.error
  if (!canEditOperationalData(guard.auth?.role)) return NextResponse.json({ error: 'Insufficient role' }, { status: 403 })

  const body = await request.json().catch(() => null) as PutBody | null
  if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  if (body.name !== undefined && !body.name.trim()) return NextResponse.json({ error: 'name cannot be empty' }, { status: 400 })

  const supabase = createServiceClient()!
  const patch: Record<string, unknown> = {}
  if (body.name !== undefined) patch.name = body.name.trim()
  if (body.description !== undefined) patch.description = body.description
  if (body.trigger_type !== undefined) patch.trigger_type = body.trigger_type
  if (body.trigger_config !== undefined) patch.trigger_config = body.trigger_config
  if (body.entry_node_id !== undefined) patch.entry_node_id = body.entry_node_id
  if (body.fallback_policy !== undefined) patch.fallback_policy = body.fallback_policy

  if (Object.keys(patch).length > 0) {
    const { error } = await supabase.from('flows').update(patch).eq('id', id).eq('business_id', guard.auth!.businessId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (body.nodes) {
    const { error: delErr } = await supabase.from('flow_nodes').delete().eq('flow_id', id)
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })
    if (body.nodes.length > 0) {
      const { error: insErr } = await supabase.from('flow_nodes').insert(
        body.nodes.map((node) => ({
          flow_id: id,
          node_key: node.node_key,
          node_type: node.node_type,
          config: node.config,
          position_x: node.position_x || 0,
          position_y: node.position_y || 0,
        }))
      )
      if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 })
    }
  }

  const [{ data: flow }, { data: nodes }] = await Promise.all([
    supabase.from('flows').select('*').eq('id', id).maybeSingle(),
    supabase.from('flow_nodes').select('*').eq('flow_id', id).order('created_at', { ascending: true }),
  ])
  return NextResponse.json({ flow, nodes: nodes || [] })
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const guard = await loadOwnedFlow(id)
  if (guard.error) return guard.error
  if (!canEditOperationalData(guard.auth?.role)) return NextResponse.json({ error: 'Insufficient role' }, { status: 403 })
  const { error } = await createServiceClient()!.from('flows').delete().eq('id', id).eq('business_id', guard.auth!.businessId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
