import { createServiceClient } from '@/lib/whatsapp/supabase'
import { normalizePhone } from '@/lib/whatsapp/graph'

// Only call from authenticated CRM routes or authenticated provider callbacks.
// Public chat must never expose history based merely on a supplied phone/email.
export async function customerContext(businessId: string, phoneNumber: string) {
  const db = createServiceClient(); if (!db) return ''
  const phone = normalizePhone(phoneNumber)
  if (!phone) return ''
  const variants = [phone, `+${phone}`]
  const [leads, contacts, calls] = await Promise.all([
    db.from('leads').select('name, notes').eq('business_id', businessId).in('phone', variants).limit(1).maybeSingle(),
    db.from('contacts').select('id').eq('business_id', businessId).in('phone_number', variants).limit(1).maybeSingle(),
    db.from('voice_calls').select('summary, created_at').eq('business_id', businessId).in('phone_number', variants).eq('status', 'completed').order('created_at', { ascending: false }).limit(3),
  ])
  const parts: string[] = []
  if (leads.data) parts.push(`CRM customer: ${leads.data.name || ''}\nNotes: ${String(leads.data.notes || '').slice(0, 3000)}`)
  if (contacts.data) {
    const { data } = await db.from('messages').select('sender, content').eq('business_id', businessId).eq('contact_id', contacts.data.id).order('timestamp', { ascending: false }).limit(12)
    if (data?.length) parts.push('Recent WhatsApp conversation:\n' + data.reverse().map(m => `${m.sender}: ${String(m.content).slice(0,1000)}`).join('\n'))
  }
  if (calls.data?.length) parts.push('Previous call summaries:\n' + calls.data.filter(c => c.summary).map(c => `${c.created_at}: ${c.summary}`).join('\n'))
  return parts.join('\n\n').slice(0, 16000)
}

export async function previousCallContext(businessId: string, phoneNumber: string) {
  const db = createServiceClient(); if (!db) return ''
  const phone = normalizePhone(phoneNumber)
  const { data } = await db.from('voice_calls').select('summary, created_at').eq('business_id', businessId).in('phone_number', [phone, `+${phone}`]).eq('status', 'completed').order('created_at', { ascending: false }).limit(3)
  return data?.filter(c => c.summary).map(c => `${c.created_at}: ${c.summary}`).join('\n') || ''
}
