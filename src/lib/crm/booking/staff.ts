import { NextResponse } from 'next/server'
import { isDenied, requireAnyPermission, requirePermission } from '@/lib/business/require-role'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { BookingError, bookingError, mutateAppointment } from './service'

export async function staffBooking(request: Request, id?: string, embeddedComplete = false) {
  const body = await request.json().catch(() => null)
  const source = embeddedComplete ? 'viewings'
    : body?.origin === 'whatsapp' ? 'whatsapp_agent' : body?.origin === 'schedule' ? 'schedule' : 'viewings'
  const auth = source === 'whatsapp_agent'
    ? await requirePermission('whatsapp', 'full')
    : await requireAnyPermission(['viewings', 'schedule'], 'full')
  if (isDenied(auth)) return auth.response
  try {
    const db = createServiceClient()
    if (!db) throw new BookingError(503, 'temporarily_unavailable', 'Booking is temporarily unavailable.')
    if (embeddedComplete) {
      id = body?.appointment_id
      if (typeof id !== 'string') throw new BookingError(400, 'invalid_fields', 'A viewing ID is required.')
      const reader = await createClient()
      const { data: row } = await reader.from('appointments').select('booking_version')
        .eq('business_id', auth.businessId).eq('id', id).maybeSingle()
      if (!row) throw new BookingError(404, 'not_found', 'Viewing unavailable.')
      if (body.version == null) body.version = row.booking_version
      // Legacy authenticated widgets submit only the appointment ID.
      if (body.requestId == null) {
        body.requestId = 'legacy-complete:' + id
        const { data: receipt } = await db.from('crm_booking_commands').select('payload')
          .eq('business_id', auth.businessId).eq('scope', 'viewings:' + auth.userId)
          .eq('request_id', body.requestId).maybeSingle()
        if (receipt) body.version = receipt.payload.version
      }
    }
    const values = {
      ...body,
      id,
      command: embeddedComplete ? 'complete' : id ? body?.command : 'create',
      contactId: source === 'whatsapp_agent' ? body?.contactId : undefined,
      sessionId: undefined, tokenHash: undefined, replyTo: undefined,
    }
    if (id && values.command === 'create') throw new BookingError(400, 'invalid_fields', 'Use the new viewing form.')
    const result = await mutateAppointment(db, { businessId: auth.businessId, actorId: auth.userId, source }, values)
    return NextResponse.json(result, { status: !id && !result.replayed ? 201 : 200 })
  } catch (error) {
    return bookingError(error)
  }
}
