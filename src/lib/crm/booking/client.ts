'use client'

import type { BookingCommand } from './contract'

export function bookingRequestId(keys: Map<string, string>, payload: unknown) {
  const fingerprint = JSON.stringify(payload)
  const existing = keys.get(fingerprint)
  if (existing) return existing
  const key = crypto.randomUUID()
  keys.set(fingerprint, key)
  return key
}

export async function saveViewing<T>(
  keys: Map<string, string>,
  values: Omit<BookingCommand, 'requestId'> & { origin?: 'schedule' | 'viewings' | 'whatsapp' },
  onConfirmation?: (state: unknown) => void,
): Promise<T> {
  const response = await fetch('/api/crm/appointments' + (values.id ? '/' + encodeURIComponent(values.id) : ''), {
    method: values.id ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...values, requestId: bookingRequestId(keys, values) }),
  })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || 'Could not save the viewing.')
  if (!body.appointment?.id) throw new Error('Could not verify the viewing save. Try again with the same details.')
  onConfirmation?.(body.confirmation)
  return body.appointment as T
}

export function bookingFeedback(state: unknown, channel: 'Email' | 'WhatsApp' | 'Customer' = 'Email') {
  switch (state) {
    case 'accepted': return channel + ' confirmation accepted for delivery.'
    case 'queued':
    case 'sending': return channel + ' confirmation queued.'
    case 'failed': return channel + ' confirmation could not be sent.'
    case 'uncertain': return channel + ' confirmation delivery could not be verified.'
    case 'skipped': return channel + ' confirmation was skipped.'
    default: return ''
  }
}
