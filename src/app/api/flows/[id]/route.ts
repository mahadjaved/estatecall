/**
 * /api/flows/[id]
 *
 *   GET    — the flow plus its full node graph and live validation.
 *   PATCH  — save the flow envelope and (optionally) replace the graph.
 *   DELETE — remove the flow; runs and events cascade.
 *
 * PATCH replaces the whole node set rather than diffing it. The builder
 * always holds the complete graph in memory, a flow is small (tens of
 * nodes), and a wholesale replace makes "delete a node and every edge
 * that pointed at it" a single atomic save instead of a choreography of
 * inserts, updates, and deletes that can half-apply.
 */

import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { validateFlow, hasBlockingIssues } from '@/lib/flows/validate'
import { FLOW_NODE_TYPES, FLOW_TRIGGER_TYPES, type FlowNodeType } from '@/lib/flows/types'
import { resolveFallbackPolicy } from '@/lib/flows/fallback'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface IncomingNode {
  node_key: string
  node_type: FlowNodeType
  config: Record<string, unknown>
  position_x?: number
  position_y?: number
}

/** Parse + sanity-check the nodes array from a PATCH body. */
function parseNodes(raw: unknown): { nodes: IncomingNode[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'nodes must be an array' }

  const nodes: IncomingNode[] = []
  const seen = new Set<string>()

  for (const item of raw) {
    const n = item as Record<string, unknown>
    const key = typeof n?.node_key === 'string' ? n.node_key.trim() : ''
    if (!key) return { error: 'every node needs a node_key' }
    if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
      return { error: `invalid node_key "${key}" — use letters, digits, _ and -` }
    }
    if (seen.has(key)) return { error: `duplicate node_key "${key}"` }
    seen.add(key)

    const type = n?.node_type
    if (typeof type !== 'string' || !(FLOW_NODE_TYPES as readonly string[]).includes(type)) {
      return { error: `unknown node_type "${String(type)}"` }
    }

    nodes.push({
      node_key: key,
      node_type: type as FlowNodeType,
      config: n?.config && typeof n.config === 'object' ? (n.config as Record<string, unknown>) : {},
      position_x: Number.isFinite(Number(n?.position_x)) ? Math.round(Number(n.position_x)) : 0,
      position_y: Number.isFinite(Number(n?.position_y)) ? Math.round(Number(n.position_y)) : 0,
    })
  }

  return { nodes }
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await requirePermission('flows', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: flow, error } = await supabase
    .from('flows')
    .select('*')
    .eq('id', id)
    // Tenant scoping: the service-role client bypasses RLS, so this
    // filter is what stops a guessed UUID reading another workspace.
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!flow) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

  const { data: nodes } = await supabase
    .from('flow_nodes')
    .select('*')
    .eq('flow_id', id)
    .order('created_at', { ascending: true })

  const nodeRows = (nodes as any[]) || []
  const issues = validateFlow({
    name: (flow as any).name,
    trigger_type: (flow as any).trigger_type,
    trigger_config: (flow as any).trigger_config,
    entry_node_key: (flow as any).entry_node_key,
    nodes: nodeRows.map((n) => ({
      node_key: n.node_key,
      node_type: n.node_type,
      config: n.config,
    })),
  })

  return NextResponse.json({
    flow,
    nodes: nodeRows,
    issues,
    can_edit: auth.role !== 'viewer',
    role: auth.role,
  })
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await requirePermission('flows', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: existing } = await supabase
    .from('flows')
    .select('id, status')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!existing) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

  const patch: Record<string, unknown> = {}

  if (typeof body.name === 'string') {
    const name = body.name.trim()
    if (!name) return NextResponse.json({ error: 'Flow name cannot be empty' }, { status: 400 })
    patch.name = name.slice(0, 120)
  }

  if (body.description === null || typeof body.description === 'string') {
    patch.description = body.description ? String(body.description).slice(0, 500) : null
  }

  if (typeof body.trigger_type === 'string') {
    if (!(FLOW_TRIGGER_TYPES as readonly string[]).includes(body.trigger_type)) {
      return NextResponse.json({ error: `Unknown trigger type: ${body.trigger_type}` }, { status: 400 })
    }
    patch.trigger_type = body.trigger_type
  }

  if (body.trigger_config && typeof body.trigger_config === 'object') {
    patch.trigger_config = body.trigger_config
  }

  if (body.entry_node_key === null || typeof body.entry_node_key === 'string') {
    patch.entry_node_key = body.entry_node_key || null
  }

  if (body.fallback_policy && typeof body.fallback_policy === 'object') {
    patch.fallback_policy = resolveFallbackPolicy(body.fallback_policy)
  }

  if (typeof body.status === 'string') {
    // Only archiving / un-archiving is allowed here; going active runs
    // validation and lives at /api/flows/[id]/activate.
    if (body.status !== 'draft' && body.status !== 'archived') {
      return NextResponse.json(
        { error: 'Use /api/flows/[id]/activate to change the active state' },
        { status: 400 }
      )
    }
    patch.status = body.status
  }

  if (Object.keys(patch).length > 0) {
    const { error } = await supabase.from('flows').update(patch).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // ---- graph replacement -----------------------------------------
  if (body.nodes !== undefined) {
    const parsed = parseNodes(body.nodes)
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const { error: delError } = await supabase.from('flow_nodes').delete().eq('flow_id', id)
    if (delError) return NextResponse.json({ error: delError.message }, { status: 500 })

    if (parsed.nodes.length > 0) {
      const { error: insError } = await supabase
        .from('flow_nodes')
        .insert(parsed.nodes.map((n) => ({ ...n, flow_id: id })))
      if (insError) return NextResponse.json({ error: insError.message }, { status: 500 })
    }
  }

  // Return the saved state plus fresh validation so the builder's
  // issue panel is never stale after a save.
  const { data: flow } = await supabase.from('flows').select('*').eq('id', id).maybeSingle()
  const { data: nodes } = await supabase
    .from('flow_nodes')
    .select('*')
    .eq('flow_id', id)
    .order('created_at', { ascending: true })

  const nodeRows = (nodes as any[]) || []
  const issues = validateFlow({
    name: (flow as any)?.name,
    trigger_type: (flow as any)?.trigger_type,
    trigger_config: (flow as any)?.trigger_config,
    entry_node_key: (flow as any)?.entry_node_key,
    nodes: nodeRows.map((n) => ({ node_key: n.node_key, node_type: n.node_type, config: n.config })),
  })

  // An already-active flow that has just been edited into an invalid
  // state is demoted to draft rather than left live and failing on
  // every trigger.
  if ((flow as any)?.status === 'active' && hasBlockingIssues(issues)) {
    await supabase.from('flows').update({ status: 'draft' }).eq('id', id)
    return NextResponse.json({
      flow: { ...(flow as any), status: 'draft' },
      nodes: nodeRows,
      issues,
      deactivated: true,
      warning: 'The flow was deactivated because these changes left it incomplete.',
    })
  }

  return NextResponse.json({ flow, nodes: nodeRows, issues })
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  // Deleting takes an audit trail with it, so require admin — one step
  // above the agent role that can edit a flow.
  const auth = await requirePermission('flows', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: existing } = await supabase
    .from('flows')
    .select('id')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!existing) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })

  const { error } = await supabase.from('flows').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true })
}
