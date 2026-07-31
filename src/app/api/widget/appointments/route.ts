import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { lead_name, lead_email, lead_phone, preferred_time, business_id, notes } = body

    if (!lead_name) {
      return NextResponse.json({ error: 'lead_name is required' }, { status: 400 })
    }

    if (preferred_time) {
      const requestedTime = new Date(preferred_time)
      if (requestedTime.getMinutes() !== 0 || requestedTime.getSeconds() !== 0) {
        return NextResponse.json({
          error: 'Please choose a time on the hour, e.g. 3:00 PM or 4:00 PM.',
        }, { status: 400 })
      }
    }

    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: appointment, error } = await supabase
      .from('appointments')
      .insert({
        business_id: business_id || null,
        lead_name,
        lead_email: lead_email || null,
        lead_phone: lead_phone || null,
        scheduled_at: preferred_time || new Date().toISOString(),
        notes: notes || null,
      })
      .select()
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ appointment }, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
