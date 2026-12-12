import { NextRequest, NextResponse } from 'next/server'
import { isDenied, requirePermission } from '@/lib/business/require-role'
import { nextLocalDay, WIDGETS, type WidgetKey } from '@/lib/dashboard/widgets'
import { hasPermission, type PermissionKey } from '@/lib/permissions'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const dynamic = 'force-dynamic'

const MODULES: Record<WidgetKey, PermissionKey> = {
  handoffs: 'whatsapp',
  viewings: 'viewings',
  pipeline: 'clients',
  inventory: 'listings',
}

const noStore = { 'Cache-Control': 'private, no-store' }

export async function GET(request: NextRequest) {
  const auth = await requirePermission('overview', 'view')
  if (isDenied(auth)) return auth.response

  const { isOwner, businessId, userId, permissions } = auth
  const allowed = (key: WidgetKey) => isOwner || (
    hasPermission(permissions, MODULES[key], 'view') &&
    (key !== 'handoffs' || hasPermission(permissions, 'sales_agents', 'view'))
  )
  const scope = { businessId, userId, isOwner }
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database unavailable' }, { status: 503, headers: noStore })

  // Look up only the assignees from authorized preview rows. Reuse lookups
  // across panels and keep the queue useful if a profile cannot be loaded.
  const authAdmin = supabase.auth.admin
  const assignees = new Map<string, Promise<string>>()
  function agentName(agentId: string | null) {
    if (!agentId) return Promise.resolve('Unassigned')
    const existing = assignees.get(agentId)
    if (existing) return existing
    const name = authAdmin.getUserById(agentId).then(({ data }) => {
      const metadata = data?.user?.user_metadata
      for (const value of [metadata?.full_name, metadata?.name]) {
        if (typeof value === 'string' && value.trim()) return value.trim()
      }
      return 'Assigned agent'
    }).catch(() => 'Assigned agent')
    assignees.set(agentId, name)
    return name
  }

  async function withAgent<T extends { agentId: string | null }>({ agentId, ...row }: T) {
    return { ...row, agent: await agentName(agentId) }
  }

  const now = new Date()
  const asOf = now.toISOString()
  const params = request.nextUrl.searchParams
  const timeZone = params.get('timeZone') || 'UTC'
  let end: Date
  let horizon: Date
  try {
    const formatter = new Intl.DateTimeFormat('en', { timeZone, dateStyle: 'short' })
    end = nextLocalDay(now, formatter)
    horizon = end
    for (let day = 0; day < 6; day++) horizon = nextLocalDay(horizon, formatter)
  } catch {
    return NextResponse.json({ error: 'Invalid time zone' }, { status: 400, headers: noStore })
  }

  const args = {
    p_business: businessId,
    p_assignee: isOwner ? null : userId,
    p_now: asOf,
    p_end: end.toISOString(),
    p_horizon: horizon.toISOString(),
  }

  if (params.has('handoffs')) {
    if (!allowed('handoffs')) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore })
    const band = params.get('handoffs')
    const offset = Number(params.get('offset') ?? 0)
    if (!['all', '0', '1', '2'].includes(band ?? '') || !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647) {
      return NextResponse.json({ error: 'Invalid queue filter' }, { status: 400, headers: noStore })
    }
    const { data, error } = await supabase.rpc('estatecall_dashboard_widget', {
      ...args,
      p_widget: 'handoffs',
      p_band: band === 'all' ? null : Number(band),
      p_offset: offset,
    })
    return error
      ? NextResponse.json({ error: 'Queue unavailable' }, { status: 503, headers: noStore })
      : NextResponse.json({ ...data, rows: await Promise.all(data.rows.map(withAgent)), asOf, scope }, { headers: noStore })
  }

  const panels = await Promise.all(WIDGETS.filter(allowed).map(async (key) => {
    try {
      const { data, error } = await supabase.rpc('estatecall_dashboard_widget', { ...args, p_widget: key })
      if (error || !data) return [key, { error: true }] as const
      if (key === 'handoffs' || key === 'viewings') {
        data.rows = await Promise.all(data.rows.map(withAgent))
        if (data.next) data.next = await withAgent(data.next)
      }
      return [key, { data }] as const
    } catch {
      return [key, { error: true }] as const
    }
  }))

  return NextResponse.json({ scope, asOf, panels: Object.fromEntries(panels) }, { headers: noStore })
}
