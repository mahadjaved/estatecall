import { NextResponse } from 'next/server'
import { requireOwner, isDenied } from '@/lib/business/require-role'
import { assignChat, getEligibleSalesAgents } from '@/lib/whatsapp/routing'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const dynamic = 'force-dynamic'

/** Owner-only manual transfer. Sales Agents cannot inspect or move peers' work. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { assigned_to?: unknown } | null
  if (typeof body?.assigned_to !== 'string') {
    return NextResponse.json({ error: 'assigned_to is required' }, { status: 400 })
  }

  const eligible = await getEligibleSalesAgents(auth.businessId)
  if (!eligible.some((agent) => agent.userId === body.assigned_to)) {
    return NextResponse.json(
      { error: 'That user is not an active Sales Agent with WhatsApp Full Access.' },
      { status: 400 }
    )
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data: contact } = await supabase
    .from('contacts')
    .select('id')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()
  if (!contact) return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })

  const ok = await assignChat({
    businessId: auth.businessId,
    contactId: id,
    assignedTo: body.assigned_to,
    assignedBy: auth.userId,
    source: 'manual',
    summary: 'Manually transferred by the workspace owner.',
  })
  return ok
    ? NextResponse.json({ ok: true, assigned_to: body.assigned_to })
    : NextResponse.json({ error: 'Could not transfer conversation' }, { status: 500 })
}
