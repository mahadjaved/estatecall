import { NextResponse } from 'next/server'
import { createOpportunitySchema } from '@/lib/crm/work-contract'
import { requireClientWork, submitWorkCommand, uuidPattern } from '@/lib/crm/work-server'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const clientId = url.searchParams.get('clientId') ?? ''
  const opportunityId = url.searchParams.get('opportunity')
  if (opportunityId && !uuidPattern.test(opportunityId)) {
    return NextResponse.json({ error: 'Opportunity unavailable.' }, { status: 404 })
  }
  const offset = Number(url.searchParams.get('offset') ?? 0)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) {
    return NextResponse.json({ error: 'Invalid page.' }, { status: 400 })
  }
  const scope = await requireClientWork(clientId, 'view')
  if ('response' in scope) return scope.response
  const { db, auth } = scope

  const matchingOpportunities = db.from('crm_opportunities').select('*, requirements:crm_requirements(*)')
    .eq('business_id', auth.businessId).eq('lead_id', clientId)
  const [opportunities, client, members] = await Promise.all([
    opportunityId ? matchingOpportunities.eq('id', opportunityId)
      : matchingOpportunities.order('created_at', { ascending: false }).order('id').range(offset, offset + 24),
    db.from('leads').select('id, name, created_by, assigned_to').eq('business_id', auth.businessId).eq('id', clientId).single(),
    auth.isOwner
      ? db.from('business_members').select('user_id, role, permissions').eq('business_id', auth.businessId).eq('is_active', true)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (opportunities.error || client.error || members.error) {
    return NextResponse.json({ error: 'Could not load client opportunities.' }, { status: 503 })
  }
  if (opportunityId && !opportunities.data?.length) {
    return NextResponse.json({ error: 'Opportunity unavailable.' }, { status: 404 })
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
