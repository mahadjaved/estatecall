import { NextResponse } from 'next/server'
import { requireOwner, requirePermission, isDenied } from '@/lib/business/require-role'
import { normalizePermissions } from '@/lib/permissions'
import { closeInactiveChats, getEligibleSalesAgents } from '@/lib/whatsapp/routing'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePermission('sales_agents', 'view')
  if (isDenied(auth)) return auth.response
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  await closeInactiveChats(auth.businessId)

  const [{ data: members }, { data: assignments }, { data: settings }, { data: rules }, { data: listings }] = await Promise.all([
    supabase
      .from('business_members')
      .select('user_id, role, permissions, is_active, joined_at')
      .eq('business_id', auth.businessId)
      .neq('role', 'owner')
      .order('joined_at'),
    supabase
      .from('chat_assignments')
      .select('assigned_to, source, responded_at, closed_at')
      .eq('business_id', auth.businessId),
    supabase
      .from('chat_transfer_settings')
      .select('mode, fixed_agent_id, inactivity_minutes')
      .eq('business_id', auth.businessId)
      .maybeSingle(),
    supabase
      .from('chat_routing_rules')
      .select('id, listing_id, sales_agent_id, created_at')
      .eq('business_id', auth.businessId)
      .order('created_at'),
    supabase
      .from('listings')
      .select('id, title, city, street_address')
      .eq('business_id', auth.businessId)
      .eq('is_active', true)
      .order('title'),
  ])

  const assignmentRows = assignments || []
  const agents = await Promise.all((members || []).map(async (member: any) => {
    const { data } = await supabase.auth.admin.getUserById(member.user_id)
    const user = data?.user
    const meta = (user?.user_metadata || {}) as Record<string, unknown>
    const rows = assignmentRows.filter((row: any) => row.assigned_to === member.user_id)
    const responded = rows.filter((row: any) => row.responded_at).length
    const total = rows.length
    const ai = rows.filter((row: any) => row.source !== 'manual').length
    const manual = total - ai
    const closed = rows.filter((row: any) => row.closed_at).length
    return {
      user_id: member.user_id,
      full_name:
        (typeof meta.full_name === 'string' && meta.full_name) ||
        (typeof meta.name === 'string' && meta.name) ||
        user?.email ||
        'Sales Agent',
      email: auth.isOwner ? user?.email || null : null,
      avatar_url: typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
      joined_at: member.joined_at,
      is_active: member.is_active !== false,
      permissions: normalizePermissions(member.permissions),
      metrics: {
        assigned_total: total,
        assigned_by_ai: ai,
        assigned_manually: manual,
        responded,
        left: Math.max(0, total - responded),
        closed,
        performance: total === 0 ? 0 : Math.round((responded / total) * 100),
      },
    }
  }))

  const listingMap = new Map((listings || []).map((listing: any) => [listing.id, listing]))
  const agentMap = new Map(agents.map((agent) => [agent.user_id, agent.full_name]))

  return NextResponse.json({
    can_manage: auth.isOwner,
    agents,
    settings: settings || { mode: 'round_robin', fixed_agent_id: null, inactivity_minutes: 1440 },
    rules: (rules || []).map((rule: any) => ({
      ...rule,
      listing: listingMap.get(rule.listing_id) || null,
      sales_agent_name: agentMap.get(rule.sales_agent_id) || 'Sales Agent',
    })),
    listings: listings || [],
  })
}

export async function PATCH(request: Request) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  const body = (await request.json().catch(() => null)) as {
    mode?: unknown
    fixed_agent_id?: unknown
    inactivity_minutes?: unknown
  } | null

  if (body?.mode !== 'round_robin' && body?.mode !== 'fixed') {
    return NextResponse.json({ error: 'mode must be round_robin or fixed' }, { status: 400 })
  }
  const inactivity = Math.floor(Number(body.inactivity_minutes))
  if (!Number.isFinite(inactivity) || inactivity < 5 || inactivity > 10080) {
    return NextResponse.json({ error: 'Inactivity must be between 5 and 10,080 minutes.' }, { status: 400 })
  }

  let fixedAgentId: string | null = null
  if (body.mode === 'fixed') {
    if (typeof body.fixed_agent_id !== 'string') {
      return NextResponse.json({ error: 'Choose a fixed Sales Agent.' }, { status: 400 })
    }
    const eligible = await getEligibleSalesAgents(auth.businessId)
    if (!eligible.some((agent) => agent.userId === body.fixed_agent_id)) {
      return NextResponse.json({ error: 'The fixed agent must have WhatsApp Full Access.' }, { status: 400 })
    }
    fixedAgentId = body.fixed_agent_id
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { error } = await supabase.from('chat_transfer_settings').upsert({
    business_id: auth.businessId,
    mode: body.mode,
    fixed_agent_id: fixedAgentId,
    inactivity_minutes: inactivity,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'business_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
