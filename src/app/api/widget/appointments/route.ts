import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const rawName = body.lead_name || body.name || body.fullName || body.client_name
    const rawEmail = body.lead_email || body.email || body.client_email
    const rawPhone = body.lead_phone || body.phone || body.phone_number || body.client_phone
    const rawTime = body.preferred_time || body.scheduled_at || body.time || body.date_time || body.datetime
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

    const supabase = createServiceClient()
    if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    const context = await resolveDeploymentBusiness(supabase, {
      ids: [body.business_id, body.businessId, body.businessID],
      slugs: [body.business_slug, body.businessSlug, body.slug, body.business_slug_id],
    })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })
    const { business } = context

    const { data: appointment, error } = await supabase
      .from('appointments')
      .insert({
        business_id: business.id,
        lead_name,
        lead_email: lead_email || null,
        lead_phone: lead_phone || null,
        scheduled_at: preferred_time || new Date().toISOString(),
        notes: notes || null,
        timezone: timezone || null,
        status: 'scheduled',
      })
      .select('id, business_id, lead_name, lead_email, lead_phone, scheduled_at, timezone, notes, status, created_at')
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
