/** Internal notes on a contact — never sent to the customer. */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params

  let body: { body?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const text = (body.body || '').trim()
  if (!text) return NextResponse.json({ error: 'Note body is required' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: contact } = await supabase
    .from('contacts')
    .select('id, assigned_to')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()
  if (!contact || (!auth.isOwner && (contact as { assigned_to?: string | null }).assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
  }

  const { data, error } = await supabase
    .from('contact_notes')
    .insert({ contact_id: id, business_id: auth.businessId, author_id: auth.userId, body: text })
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ note: data }, { status: 201 })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const noteId = request.nextUrl.searchParams.get('note_id')
  if (!noteId) return NextResponse.json({ error: 'note_id is required' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data: contact } = await supabase.from('contacts').select('assigned_to').eq('id', id).eq('business_id', auth.businessId).maybeSingle()
  if (!contact || (!auth.isOwner && (contact as { assigned_to?: string | null }).assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
  }

  const { error } = await supabase
    .from('contact_notes')
    .delete()
    .eq('id', noteId)
    .eq('contact_id', id)
    .eq('business_id', auth.businessId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
