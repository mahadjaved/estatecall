import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let cached: SupabaseClient | null = null

/**
 * Service-role Supabase client for WhatsApp server work.
 *
 * The webhook is called by Meta with no user session, so RLS-bound anon clients
 * cannot be used. Returns null (instead of throwing) when the deployment has no
 * service role key configured, so callers can degrade gracefully.
 */
export function createServiceClient(): SupabaseClient | null {
  if (cached) return cached

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceKey || url === 'supabase_url') {
    console.error('[whatsapp] Supabase service role client is not configured')
    return null
  }

  cached = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'X-Client-Info': 'estatecall-whatsapp' } },
  })
  return cached
}
