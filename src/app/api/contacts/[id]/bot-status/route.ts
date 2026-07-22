import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const { bot_status } = await request.json()

    if (!bot_status || !['active', 'paused'].includes(bot_status)) {
      return NextResponse.json({ error: 'bot_status must be "active" or "paused"' }, { status: 400 })
    }

    const supabase = await createClient()
    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: contact, error: fetchError } = await supabase
      .from('contacts')
      .select('id')
      .eq('id', id)
      .single()

    if (fetchError || !contact) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
    }

    const { error: updateError } = await supabase
      .from('contacts')
      .update({ bot_status })
      .eq('id', id)

    if (updateError) {
      console.error('Failed to update bot_status:', updateError)
      return NextResponse.json({ error: 'Failed to update bot status' }, { status: 500 })
    }

    return NextResponse.json({ success: true, bot_status })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
