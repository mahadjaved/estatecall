import { NextResponse } from 'next/server'
import { addTaskSchema } from '@/lib/crm/work-contract'
import { requireClientWork, submitWorkCommand, uuidPattern } from '@/lib/crm/work-server'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const clientId = params.get('clientId') ?? ''
  const opportunityId = params.get('opportunityId') ?? ''
  const offset = Number(params.get('offset') ?? 0)
  if (!uuidPattern.test(opportunityId) || !Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) {
    return NextResponse.json({ error: 'Invalid task request.' }, { status: 400 })
  }

  const scope = await requireClientWork(clientId, 'view')
  if ('response' in scope) return scope.response
  const { db, auth } = scope
  const { data: op, error: opportunityError } = await db.from('crm_opportunities').select('id')
    .eq('business_id', auth.businessId).eq('lead_id', clientId).eq('id', opportunityId).maybeSingle()
  if (opportunityError) return NextResponse.json({ error: 'Could not load opportunity.' }, { status: 503 })
  if (!op) return NextResponse.json({ error: 'Opportunity unavailable.' }, { status: 404 })

  let query = db.from('crm_tasks').select('*').eq('business_id', auth.businessId).eq('opportunity_id', opportunityId)
  if (params.get('history') === '1') {
    query = query.in('state', ['completed', 'cancelled']).order('finished_at', { ascending: false })
  } else {
    query = query.in('state', ['open', 'in_progress', 'snoozed']).order('is_primary', { ascending: false }).order('due_at')
  }
  const { data, error } = await query.order('id').range(offset, offset + 24)
  if (error) return NextResponse.json({ error: 'Could not load next actions.' }, { status: 503 })
  return NextResponse.json({ tasks: data ?? [], next: data?.length === 25 ? offset + 25 : null })
}

export function POST(request: Request) {
  return submitWorkCommand(request, addTaskSchema, { command: 'task_add' })
}
