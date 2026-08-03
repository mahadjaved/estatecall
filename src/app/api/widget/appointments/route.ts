import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const rawName = body.lead_name || body.name || body.fullName || body.client_name
    const rawEmail = body.lead_email || body.email || body.client_email
    const rawPhone = body.lead_phone || body.phone || body.phone_number || body.client_phone
    const rawTime = body.preferred_time || body.scheduled_at || body.time || body.date_time || body.datetime
    const rawBusinessId = body.business_id || body.businessId || null
    const rawBusinessSlug = body.business_slug || body.businessSlug || body.slug || null
    const notes = body.notes || body.description || null
    const timezone = body.timezone || null

    const lead_name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : ''
    let lead_email = typeof rawEmail === 'string' && rawEmail.trim() ? rawEmail.trim() : null
    let lead_phone = typeof rawPhone === 'string' && rawPhone.trim() ? rawPhone.trim() : null
    const preferred_time = typeof rawTime === 'string' ? rawTime.trim() : ''

    if (lead_email && (
      lead_email.toLowerCase() === 'optional@email.com' ||
      lead_email.toLowerCase() === 'n/a' ||
      lead_email.toLowerCase() === 'none' ||
      lead_email.toLowerCase() === 'null' ||
      !lead_email.includes('@')
    )) {
      lead_email = null
    }

    if (lead_phone && (
      lead_phone.toLowerCase() === 'customer_phone_captured' ||
      lead_phone.toLowerCase() === 'n/a' ||
      lead_phone.toLowerCase() === 'none' ||
      lead_phone.toLowerCase() === 'null'
    )) {
      lead_phone = null
    }

    if (!lead_name) {
      return NextResponse.json({ error: 'lead_name is required' }, { status: 400 })
    }

    if (preferred_time) {
      const requestedTime = new Date(preferred_time)
      if (isNaN(requestedTime.getTime())) {
        return NextResponse.json({ error: 'Invalid preferred_time format' }, { status: 400 })
      }
      if (requestedTime.getMinutes() !== 0 || requestedTime.getSeconds() !== 0) {
        return NextResponse.json({
          error: 'Please choose a time on the hour, e.g. 3:00 PM or 4:00 PM.',
        }, { status: 400 })
      }
    }

    const serviceClient = createServiceClient()
    const anonClient = await createClient()
    const supabase = serviceClient || anonClient

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    let businessId: string | null = typeof rawBusinessId === 'string' && rawBusinessId.trim() ? rawBusinessId.trim() : null

    if (!businessId && rawBusinessSlug) {
      const slug = typeof rawBusinessSlug === 'string' ? rawBusinessSlug.trim() : ''
      if (slug) {
        const { data: biz } = await supabase.from('businesses').select('id').eq('slug', slug).maybeSingle()
        if (biz) businessId = (biz as { id: string }).id
      }
    }

    if (!businessId) {
      const { data: first } = await supabase.from('businesses').select('id').limit(1).maybeSingle()
      if (first) businessId = (first as { id: string }).id
    }

    const { data: appointment, error } = await supabase
      .from('appointments')
      .insert({
        business_id: businessId || null,
        lead_name,
        lead_email: lead_email || null,
        lead_phone: lead_phone || null,
        scheduled_at: preferred_time || new Date().toISOString(),
        notes: notes || null,
        timezone: timezone || null,
        status: 'scheduled',
      })
      .select()
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ appointment }, { status: 201 })
  } catch (err) {
    console.error('[widget/appointments] error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
