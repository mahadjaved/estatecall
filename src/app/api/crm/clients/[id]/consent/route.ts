import { NextResponse } from 'next/server'
import { consentSchema } from '@/lib/crm/work-contract'
import { requireClientWork, submitWorkCommand } from '@/lib/crm/work-server'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const scope = await requireClientWork(id, 'view')
  if ('response' in scope) return scope.response
  const { auth, db } = scope
  const { data, error } = await db.rpc('crm_current_consent', { p_business: auth.businessId, p_lead: id })
  if (error) return NextResponse.json({ error: 'Could not load communication preferences.' }, { status: 503 })
  return NextResponse.json({ consent: data ?? [], canEdit: auth.isOwner || auth.permissions.clients === 'full' })
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return submitWorkCommand(request, consentSchema, { command: 'consent', clientId: id })
}
