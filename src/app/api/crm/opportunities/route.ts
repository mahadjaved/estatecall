import { NextResponse } from 'next/server'
import { createOpportunitySchema } from '@/lib/crm/work-contract'
import { requireClientWork, submitWorkCommand } from '@/lib/crm/work-server'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const clientId = url.searchParams.get('clientId') ?? ''
  const offset = Number(url.searchParams.get('offset') ?? 0)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) {
    return NextResponse.json({ error: 'Invalid page.' }, { status: 400 })
  }
  const scope = await requireClientWork(clientId, 'view')
  if ('response' in scope) return scope.response
  const { db, auth } = scope

  if (url.searchParams.get('forBooking') === '1') {
    if (!auth.isOwner && auth.permissions.clients !== 'full') {
      return NextResponse.json({ opportunities: [], next: null })
    }
    let options = db.from('crm_opportunities').select('id, title, intent').eq('business_id', auth.businessId)
      .eq('lead_id', clientId).eq('state', 'active')
    if (!auth.isOwner) options = options.eq('owner_id', auth.userId)
    const { data, error } = await options.order('title').order('id').range(offset, offset + 24)
    if (error) return NextResponse.json({ error: 'Could not load booking opportunities.' }, { status: 503 })
    return NextResponse.json({ opportunities: data ?? [], next: data?.length === 25 ? offset + 25 : null })
  }

  const [opportunities, client, members] = await Promise.all([
    db.from('crm_opportunities').select('*, requirements:crm_requirements(*)')
      .eq('business_id', auth.businessId).eq('lead_id', clientId)
      .order('created_at', { ascending: false }).order('id').range(offset, offset + 24),
    db.from('leads').select('id, name, created_by, assigned_to').eq('business_id', auth.businessId).eq('id', clientId).single(),
    auth.isOwner
      ? db.from('business_members').select('user_id, role, permissions').eq('business_id', auth.businessId).eq('is_active', true)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (opportunities.error || client.error || members.error) {
    return NextResponse.json({ error: 'Could not load client opportunities.' }, { status: 503 })
  }
  const visibleOwners = new Set([client.data?.created_by, client.data?.assigned_to])
  const ownerIds = [...new Set([
    auth.userId,
    ...(members.data ?? []).filter((m) => m.role === 'owner' || (visibleOwners.has(m.user_id) && m.permissions?.clients === 'full')).map((m) => m.user_id),
  ])]
  const namedIds = [...new Set([...ownerIds, ...(opportunities.data ?? []).map((record) => record.owner_id)])]
  // Eligibility comes from membership and client access. Account names are display data.
  const names = Object.fromEntries(await Promise.all(namedIds.map(async (id) => {
    const { data } = await db.auth.admin.getUserById(id)
    const meta = data.user?.user_metadata
    const label = meta?.full_name || meta?.name
    return [id, typeof label === 'string' ? label : '']
  })))
  return NextResponse.json({
    opportunities: opportunities.data ?? [],
    next: opportunities.data?.length === 25 ? offset + 25 : null,
    owners: ownerIds.map((id) => ({ id, name: id === auth.userId ? 'Me' : names[id] || (id === client.data?.assigned_to ? 'Assigned client agent' : 'Client team member') })),
    ownerNames: names,
    actorId: auth.userId,
    canEdit: auth.isOwner || auth.permissions.clients === 'full',
    isOwner: auth.isOwner,
  })
}

export function POST(request: Request) {
  return submitWorkCommand(request, createOpportunitySchema, { command: 'create' })
}
