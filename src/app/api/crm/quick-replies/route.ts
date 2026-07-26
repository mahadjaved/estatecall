/**
 * Quick replies — reusable message snippets for the inbox composer.
 * Typing "/" in the composer opens the picker.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('quick_replies')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('shortcut')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ quick_replies: data || [] })
}

export async function POST(request: NextRequest) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  let body: { shortcut?: string; body?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  // Store shortcuts without the leading slash; the UI adds it for display.
  const shortcut = (body.shortcut || '').trim().replace(/^\/+/, '')
  const text = (body.body || '').trim()

  if (!shortcut) return NextResponse.json({ error: 'Shortcut is required' }, { status: 400 })
  if (!text) return NextResponse.json({ error: 'Reply body is required' }, { status: 400 })
  if (/\s/.test(shortcut)) return NextResponse.json({ error: 'Shortcut cannot contain spaces' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('quick_replies')
    .upsert(
      { business_id: auth.businessId, shortcut, body: text },
      { onConflict: 'business_id,shortcut' }
    )
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ quick_reply: data }, { status: 201 })
}

export async function DELETE(request: NextRequest) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const id = request.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { error } = await supabase
    .from('quick_replies')
    .delete()
    .eq('id', id)
    .eq('business_id', auth.businessId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
