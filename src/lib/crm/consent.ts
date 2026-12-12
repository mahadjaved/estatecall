import type { SupabaseClient } from '@supabase/supabase-js'

export type ConsentRecord = {
  channel: 'whatsapp' | 'phone' | 'email'
  purpose: 'service' | 'marketing'
  status: 'opted_in' | 'opted_out'
  evidence: string
  recorded_at: string
}

export async function whatsappConsent(db: SupabaseClient, businessId: string, clientId: string) {
  const { data, error } = await db.rpc('crm_current_consent', {
    p_business: businessId, p_lead: clientId, p_channel: 'whatsapp',
  })
  if (error) return null
  const records = (data ?? []) as ConsentRecord[]
  return {
    serviceBlocked: records.some((record) => record.purpose === 'service' && record.status === 'opted_out'),
    marketingBlocked: records.some((record) => record.purpose === 'marketing' && record.status === 'opted_out'),
  }
}

export function isBlockedTemplate(marketingBlocked: boolean, category: string | undefined) {
  // When marketing was explicitly declined, only a verified non-marketing
  // category may pass, including when a legacy caller submits only a name.
  return marketingBlocked && category !== 'UTILITY' && category !== 'AUTHENTICATION'
}
