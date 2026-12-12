import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { bookingError, customerAppointment, mutateAppointment } from '@/lib/crm/booking/service'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

async function manage(request: Request, method: 'read' | 'update' | 'cancel') {
  const token = request.headers.get('authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1]
  if (!token || process.env.BOOKING_CUSTOMER_PORTAL !== 'true') {
    return NextResponse.json({ error: 'Contact your agent to manage this viewing.' }, { status: 410, headers })
  }
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Customer access temporarily unavailable.' }, { status: 503, headers })
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const { data: access, error: accessError } = await db.from('crm_booking_portal_tokens').select('appointment_id')
    .eq('token_hash', tokenHash).is('revoked_at', null).gt('expires_at', new Date().toISOString()).maybeSingle()
  if (accessError) return NextResponse.json({ error: 'Customer access temporarily unavailable.' }, { status: 503, headers })
  if (!access) return NextResponse.json({ error: 'This viewing link has expired or been revoked.' }, { status: 404, headers })
  const { data: appointment, error: appointmentError } = await db.from('appointments')
    .select('id, business_id, scheduled_at, ends_at, timezone, status, booking_version')
    .eq('id', access.appointment_id).maybeSingle()
  if (appointmentError) return NextResponse.json({ error: 'Customer access temporarily unavailable.' }, { status: 503, headers })
  if (!appointment) return NextResponse.json({ error: 'Viewing unavailable.' }, { status: 404, headers })
  if (method === 'read') return NextResponse.json({ appointment: customerAppointment(appointment) }, { headers })
  const body = await request.json().catch(() => null)
  try {
    const result = await mutateAppointment(db, { businessId: appointment.business_id, source: 'portal' }, {
      id: appointment.id, tokenHash, version: body?.version, requestId: body?.requestId,
      command: method === 'cancel' ? 'cancel' : body?.command === 'confirm' ? 'confirm' : 'request_reschedule',
      scheduledAt: body?.scheduledAt, timezone: body?.timezone,
    })
    return NextResponse.json({ appointment: customerAppointment(result.appointment), replayed: result.replayed }, { headers })
  } catch (error) {
    const response = bookingError(error)
    response.headers.set('Cache-Control', 'no-store')
    return response
  }
}

export const GET = (request: Request) => manage(request, 'read')
export const PATCH = (request: Request) => manage(request, 'update')
export const DELETE = (request: Request) => manage(request, 'cancel')
