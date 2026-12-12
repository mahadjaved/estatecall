import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { bookingSchema } from './contract'
import { dispatchBookings, type ConfirmationState } from './outbox'

export type BookingSource = 'schedule' | 'viewings' | 'whatsapp_agent' | 'website' | 'widget' | 'whatsapp' | 'portal'

const knownErrors: Record<string, string> = {
  slot_taken: 'This time conflicts with an existing viewing. Choose a different time.',
  stale_version: 'This viewing changed. Reload it before trying again.',
  stale_draft: 'This booking preview has expired. Ask for a new preview.',
  request_mismatch: 'This request was already used for different booking details.',
  invalid_time: 'Choose a valid future date, time, duration, and time zone.',
  invalid_interval: 'Choose a time on a 15-minute boundary.',
  outside_working_hours: 'Choose a time within working hours.',
  invalid_assignee: 'Choose an active agent with Schedule or Viewings access.',
  invalid_transition: 'This viewing cannot move to that status.',
}

export class BookingError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields?: Record<string, string[]>) {
    super(message)
  }
}

export function bookingError(error: unknown) {
  const failure = error instanceof BookingError ? error : new BookingError(503, 'temporarily_unavailable', 'Booking is temporarily unavailable. Retry with the same details.')
  return NextResponse.json({ error: failure.message, code: failure.code, fields: failure.fields }, { status: failure.status })
}

export async function mutateAppointment(
  db: SupabaseClient,
  context: { businessId: string; actorId?: string; source: BookingSource },
  raw: unknown,
) {
  const parsed = bookingSchema.safeParse(raw)
  if (!parsed.success) throw new BookingError(400, 'invalid_fields', 'Check the booking details.', parsed.error.flatten().fieldErrors)
  const { requestId, ...values } = parsed.data
  const { data, error } = await db.rpc('crm_booking_mutate', {
    p_business: context.businessId,
    p_actor: context.actorId ?? null,
    p_source: context.source,
    p_request: requestId,
    p_values: values,
  })
  if (error || !data?.appointment?.id) {
    const code = error?.message ?? 'temporarily_unavailable'
    const status = error?.code === 'P0002' ? 404 : error?.code === '42501' ? 403
      : ['23505', '23P01'].includes(error?.code ?? '') ? 409 : error?.code === '22000' ? 422
      : error?.code?.startsWith('22') ? 400 : 503
    if (status === 503) console.error('[booking] command failed', error?.code)
    throw new BookingError(status, knownErrors[code] ? code : status === 503 ? 'temporarily_unavailable' : 'booking_rejected',
      knownErrors[code] ?? (status === 503 ? 'Booking is temporarily unavailable. Retry with the same details.' : 'This booking request could not be applied.'))
  }
  const result = data as { appointment: Record<string, unknown> & { id: string }; replayed: boolean; confirmation: ConfirmationState | null }
  // The RPC has already committed. Dispatcher errors cannot change the result.
  try {
    const state = await dispatchBookings(db, result.appointment.id)
    if (state) result.confirmation = state
  } catch {
    console.error('[booking] could not dispatch committed outbox work')
  }
  return result
}

export function customerAppointment(row: Record<string, unknown>) {
  return {
    id: row.id, lead_name: row.lead_name, scheduled_at: row.scheduled_at, ends_at: row.ends_at,
    timezone: row.timezone, status: row.status, booking_version: row.booking_version,
  }
}
