import { NextResponse } from 'next/server'
import { requireOwner, isDenied } from '@/lib/business/require-role'
import { getEligibleSalesAgents } from '@/lib/whatsapp/routing'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  const body = (await request.json().catch(() => null)) as { listing_id?: unknown; sales_agent_id?: unknown } | null
  if (typeof body?.listing_id !== 'string' || typeof body?.sales_agent_id !== 'string') {
    return NextResponse.json({ error: 'listing_id and sales_agent_id are required' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const [{ data: listing }, eligible] = await Promise.all([
    supabase.from('listings').select('id').eq('id', body.listing_id).eq('business_id', auth.businessId).maybeSingle(),
    getEligibleSalesAgents(auth.businessId),
  ])
  if (!listing) return NextResponse.json({ error: 'Listing not found' }, { status: 404 })
  if (!eligible.some((agent) => agent.userId === body.sales_agent_id)) {
    return NextResponse.json({ error: 'The Sales Agent must have WhatsApp Full Access.' }, { status: 400 })
  }

  const { data, error } = await supabase.from('chat_routing_rules').upsert({
    business_id: auth.businessId,
    listing_id: body.listing_id,
    sales_agent_id: body.sales_agent_id,
  }, { onConflict: 'business_id,listing_id' }).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ rule: data })
}

export async function DELETE(request: Request) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  const id = new URL(request.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { error } = await supabase.from('chat_routing_rules').delete().eq('id', id).eq('business_id', auth.businessId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
