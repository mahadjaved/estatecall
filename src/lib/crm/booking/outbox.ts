import type { SupabaseClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { getConfigByBusinessId } from '@/lib/whatsapp/config'
import { sendAndRecordText } from '@/lib/whatsapp/outbound'
import { whatsappConsent } from '@/lib/crm/consent'

export type ConfirmationState = 'queued' | 'sending' | 'accepted' | 'failed' | 'uncertain' | 'skipped'

type Job = {
  id: string
  appointment_id: string
  business_id: string
  appointment_version: number
  channel: 'internal' | 'email' | 'whatsapp'
  event: string
  payload: { name: string; email: string | null; contactId: string | null; scheduledAt: string; timezone: string; replyTo: string | null }
}

const titles: Record<string, string> = {
  create: 'New viewing', approve: 'Viewing approved', reschedule: 'Viewing rescheduled',
  request_reschedule: 'Reschedule requested', approve_reschedule: 'Reschedule approved',
  deny_reschedule: 'Reschedule denied', cancel: 'Viewing cancelled', confirm: 'Viewing confirmed',
  complete: 'Viewing completed', no_show: 'Viewing marked no-show',
}

async function deliver(db: SupabaseClient, job: Job): Promise<{ state: ConfirmationState; providerId?: string }> {
  const { business_id: business, appointment_id: appointment, payload } = job
  if (job.channel === 'internal') {
    const { error } = await db.from('notifications').insert({
      id: job.id, business_id: business, ref_id: appointment,
      type: job.event.includes('reschedule') ? 'reschedule' : 'appointment',
      title: titles[job.event], description: payload.name,
    })
    return { state: !error || error.code === '23505' ? 'accepted' : 'queued' }
  }

  const { data: newer, error: newerError } = await db.from('crm_booking_outbox')
    .select('id').eq('appointment_id', appointment).neq('channel', 'internal')
    .gt('appointment_version', job.appointment_version).limit(1).maybeSingle()
  if (newerError) return { state: 'queued' }
  if (newer) return { state: 'skipped' }

  const { data: current, error } = await db.from('appointments')
    .select('status, scheduled_at, lead_id, lead_email, crm_contact_id')
    .eq('id', appointment).eq('business_id', business).maybeSingle()
  if (error) return { state: 'queued' }
  if (!current || !['scheduled', 'confirmed'].includes(current.status) ||
    new Date(current.scheduled_at).getTime() !== new Date(payload.scheduledAt).getTime() ||
    current.lead_email !== payload.email || current.crm_contact_id !== payload.contactId) return { state: 'skipped' }

  const when = new Date(payload.scheduledAt).toLocaleString('en', {
    timeZone: payload.timezone || 'UTC', dateStyle: 'full', timeStyle: 'short',
  })
  const text = `Your viewing is booked for ${when} (${payload.timezone || 'UTC'}).`
  if (job.channel === 'email') {
    if (!process.env.RESEND_API_KEY || !payload.email) return { state: 'failed' }
    if (current.lead_id) {
      const { data: consent, error: consentError } = await db.rpc('crm_current_consent', {
        p_business: business, p_lead: current.lead_id, p_channel: 'email',
      })
      if (consentError) return { state: 'queued' }
      if (consent?.some((record: { purpose: string; status: string }) =>
        record.purpose === 'service' && record.status === 'opted_out')) return { state: 'skipped' }
    }
    const { data, error: failure } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: process.env.BOOKING_EMAIL_FROM || 'EstateCall <onboarding@resend.dev>',
      to: payload.email, subject: 'Viewing booked', text,
    }, { idempotencyKey: 'booking-' + job.id })
    return failure || !data?.id ? { state: 'failed' } : { state: 'accepted', providerId: data.id }
  }

  const { data: contact, error: contactError } = await db.from('contacts')
    .select('id, lead_id, phone_number, wa_user_id, last_inbound_at')
    .eq('business_id', business).eq('id', payload.contactId).maybeSingle()
  if (contactError) return { state: 'queued' }
  const recipient = contact?.phone_number || contact?.wa_user_id
  if (!contact || !recipient || Date.now() - Date.parse(contact.last_inbound_at || '') >= 86_400_000 ||
    !contact.last_inbound_at) return { state: 'skipped' }
  const consent = contact.lead_id ? await whatsappConsent(db, business, contact.lead_id) : null
  if (!consent) return { state: 'queued' }
  if (consent.serviceBlocked) return { state: 'skipped' }
  const config = await getConfigByBusinessId(business)
  if (!config?.is_active || !config.phone_number_id || !config.access_token) return { state: 'failed' }
  const sent = await sendAndRecordText(config, {
    contactId: contact.id, to: recipient, content: text, sender: 'bot', replyToMessageId: payload.replyTo || undefined,
  })
  return sent.ok ? { state: 'accepted', providerId: sent.waMessageIds[0] }
    : { state: sent.deliveryUnknown ? 'uncertain' : 'failed' }
}

export async function dispatchBookings(db: SupabaseClient, appointment?: string) {
  const cutoff = new Date(Date.now() - 5 * 60_000).toISOString()
  // Internal notification IDs are deterministic, so a lost response or a
  // stalled process can safely retry those writes.
  const recover = db.from('crm_booking_outbox').update({ state: 'queued' })
    .eq('channel', 'internal').eq('state', 'sending').lt('claimed_at', cutoff)
  await (appointment ? recover.eq('appointment_id', appointment) : recover)
  const expire = db.from('crm_booking_outbox').update({ state: 'uncertain' }).neq('channel', 'internal').eq('state', 'sending').lt('claimed_at', cutoff)
  await (appointment ? expire.eq('appointment_id', appointment) : expire)
  const pending = db.from('crm_booking_outbox').select('*').eq('state', 'queued').order('created_at').limit(20)
  const { data, error } = await (appointment ? pending.eq('appointment_id', appointment) : pending)
  if (error) throw error
  for (const job of (data ?? []) as Job[]) {
    const { data: claim, error: claimError } = await db.from('crm_booking_outbox')
      .update({ state: 'sending', claimed_at: new Date().toISOString() })
      .eq('id', job.id).eq('state', 'queued').select('id').maybeSingle()
    if (claimError) throw claimError
    if (!claim) continue
    const delivery = await deliver(db, job).catch(() => ({ state: 'uncertain' }) as { state: ConfirmationState; providerId?: string })
    const { error: saveError } = await db.from('crm_booking_outbox')
      .update({ state: delivery.state, provider_id: delivery.providerId ?? null })
      .eq('id', job.id).in('state', ['sending','uncertain'])
    if (saveError) throw saveError
    if (job.channel === 'whatsapp' && delivery.providerId) {
      await db.rpc('crm_booking_reconcile_whatsapp', { p_business: job.business_id, p_provider_id: delivery.providerId })
    }
  }
  if (!appointment) return null
  const { data: latest } = await db.from('crm_booking_outbox').select('state').eq('appointment_id', appointment)
    .neq('channel', 'internal').order('appointment_version', { ascending: false }).limit(1).maybeSingle()
  return (latest?.state ?? null) as ConfirmationState | null
}
