/** Attach / detach tags on a contact. */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { runAutomationsForTrigger } from '@/lib/automations/engine'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function assertOwned(businessId: string, contactId: string) {
  const supabase = createServiceClient()
  if (!supabase) return null
  const { data } = await supabase
    .from('contacts')
    .select('id')
    .eq('id', contactId)
    .eq('business_id', businessId)
    .maybeSingle()
  return data ? supabase : null
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const supabase = await assertOwned(auth.businessId, id)
  if (!supabase) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })

  let body: { tag_id?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  if (!body.tag_id) return NextResponse.json({ error: 'tag_id is required' }, { status: 400 })

  // Ensure the tag belongs to the same business before linking.
  const { data: tag } = await supabase
    .from('tags')
    .select('id')
    .eq('id', body.tag_id)
    .eq('business_id', auth.businessId)
    .maybeSingle()
  if (!tag) return NextResponse.json({ error: 'Tag not found' }, { status: 404 })

  // Only dispatch when the link is genuinely new — re-applying an existing
  // tag from the sidebar must not re-run the automation.
  const { data: alreadyTagged } = await supabase
    .from('contact_tags')
    .select('tag_id')
    .eq('contact_id', id)
    .eq('tag_id', body.tag_id)
    .maybeSingle()

  const { error } = await supabase
    .from('contact_tags')
    .upsert({ contact_id: id, tag_id: body.tag_id }, { onConflict: 'contact_id,tag_id' })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if (!alreadyTagged) {
    await runAutomationsForTrigger({
      businessId: auth.businessId,
      triggerType: 'tag_added',
      contactId: id,
      context: { tag_id: body.tag_id },
    })
  }

  return NextResponse.json({ success: true })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const tagId = request.nextUrl.searchParams.get('tag_id')
  if (!tagId) return NextResponse.json({ error: 'tag_id is required' }, { status: 400 })

  const supabase = await assertOwned(auth.businessId, id)
  if (!supabase) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })

  const { error } = await supabase.from('contact_tags').delete().eq('contact_id', id).eq('tag_id', tagId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
