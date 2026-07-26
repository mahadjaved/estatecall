import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canEditOperationalData } from '@/lib/business/access'
import { getFlowTemplate } from '@/lib/flows/templates'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('flows')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ flows: data || [] })
}

export async function POST(request: Request) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canEditOperationalData(auth.role)) return NextResponse.json({ error: 'Insufficient role' }, { status: 403 })

  const body = await request.json().catch(() => null) as null | {
    name?: string
    description?: string | null
    trigger_type?: 'keyword' | 'first_inbound_message' | 'manual'
    trigger_config?: Record<string, unknown>
    template_slug?: string
  }
  if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  if (body.template_slug) {
    const template = getFlowTemplate(body.template_slug)
    if (!template) return NextResponse.json({ error: `Unknown template ${body.template_slug}` }, { status: 400 })

    const { data: flow, error: flowError } = await supabase
      .from('flows')
      .insert({
        business_id: auth.businessId,
        created_by: auth.userId,
        name: body.name?.trim() || template.name,
        description: template.description,
        status: 'draft',
        trigger_type: template.trigger_type,
        trigger_config: template.trigger_config,
        entry_node_id: template.entry_node_id,
      })
      .select('*')
      .single()

    if (flowError || !flow) return NextResponse.json({ error: flowError?.message || 'Failed to create flow' }, { status: 500 })

    const { error: nodesError } = await supabase.from('flow_nodes').insert(
      template.nodes.map((node) => ({
        flow_id: flow.id,
        node_key: node.node_key,
        node_type: node.node_type,
        config: node.config,
        position_x: node.position_x ?? 0,
        position_y: node.position_y ?? 0,
      }))
    )
    if (nodesError) {
      await supabase.from('flows').delete().eq('id', flow.id)
      return NextResponse.json({ error: nodesError.message }, { status: 500 })
    }

    return NextResponse.json({ flow }, { status: 201 })
  }

  const name = body.name?.trim()
  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 })

  const { data, error } = await supabase
    .from('flows')
    .insert({
      business_id: auth.businessId,
      created_by: auth.userId,
      name,
      description: body.description || null,
      status: 'draft',
      trigger_type: body.trigger_type || 'keyword',
      trigger_config: body.trigger_config || { keywords: [] },
    })
    .select('*')
    .single()

  if (error || !data) return NextResponse.json({ error: error?.message || 'Failed to create flow' }, { status: 500 })
  return NextResponse.json({ flow: data }, { status: 201 })
}
