/**
 * POST /api/flows/[id]/run — start this flow for one contact, now.
 *
 * Backs the "Run for a contact" action on the flow detail page and is
 * how a `manual`-trigger flow is ever executed. Also the fastest way to
 * smoke-test a flow you've just built without waiting for a customer to
 * message in.
 *
 * Body: `{ "contact_id": "<uuid>" }`.
 */

import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { startFlowForContact } from '@/lib/flows/engine'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  const auth = await requirePermission('flows', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const body = (await request.json().catch(() => null)) as { contact_id?: unknown } | null
  const contactId = typeof body?.contact_id === 'string' ? body.contact_id : ''
  if (!contactId) return NextResponse.json({ error: 'contact_id is required' }, { status: 400 })

  const { data: flow } = await supabase
    .from('flows')
    .select('id, status, entry_node_key')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!flow) return NextResponse.json({ error: 'Flow not found' }, { status: 404 })
  if (!(flow as any).entry_node_key) {
    return NextResponse.json({ error: 'This flow has no entry node yet' }, { status: 400 })
  }

  // The contact must belong to the caller's workspace: the engine runs
  // with the service-role client, so a forged id would otherwise let a
  // flow message someone else's contact.
  const { data: contact } = await supabase
    .from('contacts')
    .select('id')
    .eq('id', contactId)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!contact) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })

  const result = await startFlowForContact({ flowId: id, contactId, triggerEvent: 'manual' })

  if (!result.consumed) {
    return NextResponse.json(
      { error: 'The flow could not be started. Check that it has an entry node.' },
      { status: 400 }
    )
  }

  if (result.outcome === 'duplicate_inbound_ignored') {
    return NextResponse.json(
      { error: 'This contact is already in an active flow run.', flow_run_id: result.flow_run_id },
      { status: 409 }
    )
  }

  return NextResponse.json({ ok: true, flow_run_id: result.flow_run_id, outcome: result.outcome })
}
