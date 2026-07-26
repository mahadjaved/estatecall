import { createClient } from '@/lib/supabase/server'

export interface AuthedBusiness {
  userId: string
  businessId: string
  businessName: string
}

/**
 * Resolve the signed-in user's business for dashboard-only WhatsApp endpoints.
 * Returns null when there is no session or no business — callers respond 401/404.
 */
export async function getAuthedBusiness(): Promise<AuthedBusiness | null> {
  const supabase = await createClient()
  if (!supabase) return null

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data: business } = await supabase
    .from('businesses')
    .select('id, name')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle()

  if (!business) return null

  const row = business as { id: string; name: string }
  return { userId: user.id, businessId: row.id, businessName: row.name }
}
