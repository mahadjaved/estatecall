/** Attach / detach tags on a contact. */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function assertOwned(businessId: string, contactId: string, userId: string, isOwner: boolean) {
  const supabase = createServiceClient()
  if (!supabase) return null
  const { data } = await supabase
    .from('contacts')
    .select('id, assigned_to')
    .eq('id', contactId)
    .eq('business_id', businessId)
    .maybeSingle()
  return data && (isOwner || (data as { assigned_to?: string | null }).assigned_to === userId) ? supabase : null
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const supabase = await assertOwned(auth.businessId, id, auth.userId, auth.isOwner)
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

  const { error } = await supabase
    .from('contact_tags')
    .upsert({ contact_id: id, tag_id: body.tag_id }, { onConflict: 'contact_id,tag_id' })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const tagId = request.nextUrl.searchParams.get('tag_id')
  if (!tagId) return NextResponse.json({ error: 'tag_id is required' }, { status: 400 })

  const supabase = await assertOwned(auth.businessId, id, auth.userId, auth.isOwner)
  if (!supabase) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })

  const { error } = await supabase.from('contact_tags').delete().eq('contact_id', id).eq('tag_id', tagId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
