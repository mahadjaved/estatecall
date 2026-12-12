import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { sessionKeyPattern } from '@/lib/crm/identity'
import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { BookingError, bookingError, customerAppointment, mutateAppointment } from './service'

function clean(value: unknown) {
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

export function publicBookingValues(body: Record<string, unknown>) {
  const email = clean(body.lead_email || body.email || body.client_email)
  const phone = clean(body.lead_phone || body.phone || body.phone_number || body.client_phone)
  const session = body.chat_session_id
  return {
    command: 'create' as const,
    name: clean(body.lead_name || body.name || body.fullName || body.client_name),
    email: email && email.includes('@') && email.toLowerCase() !== 'optional@email.com' ? email : undefined,
    phone: phone && !['customer_phone_captured', 'n/a', 'none', 'null'].includes(phone.toLowerCase()) ? phone : undefined,
    scheduledAt: clean(body.preferred_time || body.scheduled_at || body.time || body.date_time || body.datetime),
    timezone: clean(body.timezone) || 'UTC',
    notes: clean(body.notes || body.description),
    listingId: clean(body.listing_id),
    sessionId: typeof session === 'string' && sessionKeyPattern.test(session) ? session : undefined,
  }
}

export async function bookPublic(request: Request, source: 'website' | 'widget') {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Enter your viewing details.' }, { status: 400 })
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Booking temporarily unavailable.' }, { status: 503 })
  const context = await resolveDeploymentBusiness(db, {
    ids: [body.business_id, body.businessId, body.businessID],
    slugs: [body.business_slug, body.businessSlug, body.slug, body.business_slug_id],
  })
  if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })
  const values = publicBookingValues(body)
  // Existing external embeds may omit the key. An identical submitted draft
  // still receives the same receipt. Current forms send their own UUID.
  const requestId = body.requestId ?? 'embed:' + createHash('sha256').update(JSON.stringify(values)).digest('hex')
  try {
    if (!values.name) throw new BookingError(400, 'invalid_fields', 'Enter your name.')
    const result = await mutateAppointment(db, { businessId: context.business.id, source }, { ...values, requestId })
    return NextResponse.json({ ...result, appointment: customerAppointment(result.appointment) },
      { status: result.replayed ? 200 : 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return bookingError(error)
  }
}
