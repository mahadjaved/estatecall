/**
 * /api/flows
 *
 *   GET  — list the workspace's flows with a run-count summary.
 *   POST — create a flow, optionally cloned from a template.
 *
 * RBAC: reading needs `viewer`; creating needs `agent`. The guard is
 * mandatory here rather than merely defence-in-depth, because these
 * handlers write through the service-role client, which bypasses RLS.
 */

import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { getTemplate } from '@/lib/flows/templates'
import { validateFlow, hasBlockingIssues } from '@/lib/flows/validate'
import { DEFAULT_FALLBACK_POLICY, FLOW_TRIGGER_TYPES, type FlowTriggerType } from '@/lib/flows/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePermission('flows', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('flows')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const flows = (data as any[]) || []

  // Active-run counts in one query rather than one per flow.
  const { data: runs } = await supabase
    .from('flow_runs')
    .select('flow_id, status')
    .eq('business_id', auth.businessId)

  const active = new Map<string, number>()
  for (const run of ((runs as { flow_id: string; status: string }[] | null) ?? [])) {
    if (run.status !== 'active') continue
    active.set(run.flow_id, (active.get(run.flow_id) ?? 0) + 1)
  }

  return NextResponse.json({
    flows: flows.map((f) => ({ ...f, active_runs: active.get(f.id) ?? 0 })),
    can_edit: true,
    role: auth.role,
  })
}

export async function POST(request: Request) {
  const auth = await requirePermission('flows', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const body = (await request.json().catch(() => null)) as {
    name?: unknown
    description?: unknown
    trigger_type?: unknown
    trigger_config?: unknown
    template_slug?: unknown
    status?: unknown
  } | null

  if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

  const template = typeof body.template_slug === 'string' ? getTemplate(body.template_slug) : null

  const name =
    (typeof body.name === 'string' && body.name.trim()) || template?.name || 'Untitled flow'
  const triggerType = (
    typeof body.trigger_type === 'string' ? body.trigger_type : template?.trigger_type || 'keyword'
  ) as FlowTriggerType

  if (!(FLOW_TRIGGER_TYPES as readonly string[]).includes(triggerType)) {
    return NextResponse.json({ error: `Unknown trigger type: ${triggerType}` }, { status: 400 })
  }

  const triggerConfig =
    (body.trigger_config && typeof body.trigger_config === 'object'
      ? (body.trigger_config as Record<string, unknown>)
      : null) ??
    template?.trigger_config ??
    {}

  const { data: flow, error } = await supabase
    .from('flows')
    .insert({
      business_id: auth.businessId,
      created_by: auth.userId,
      name,
      description:
        (typeof body.description === 'string' ? body.description : null) ??
        template?.description ??
        null,
      // New flows always start as drafts: activation goes through
      // /api/flows/[id]/activate so validation can never be skipped.
      status: 'draft',
      trigger_type: triggerType,
      trigger_config: triggerConfig,
      entry_node_key: template?.entry_node_key ?? null,
      fallback_policy: DEFAULT_FALLBACK_POLICY,
    })
    .select('*')
    .single()

  if (error || !flow) {
    return NextResponse.json({ error: error?.message || 'Could not create flow' }, { status: 500 })
  }

  if (template) {
    const rows = template.nodes.map((n, i) => ({
      flow_id: (flow as { id: string }).id,
      node_key: n.node_key,
      node_type: n.node_type,
      config: n.config,
      // Left at the origin so the builder's dagre pass lays the
      // template out on first open.
      position_x: 0,
      position_y: 0,
    }))
    const { error: nodeError } = await supabase.from('flow_nodes').insert(rows)
    if (nodeError) {
      // Don't leave a half-built flow behind.
      await supabase.from('flows').delete().eq('id', (flow as { id: string }).id)
      return NextResponse.json({ error: nodeError.message }, { status: 500 })
    }
  }

  return NextResponse.json({ flow }, { status: 201 })
}
