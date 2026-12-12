import type { SupabaseClient } from '@supabase/supabase-js'

export async function assignClient(
  db: SupabaseClient,
  input: { businessId: string; clientId: string; assigneeId: string | null; actorId: string },
) {
  return db.rpc('crm_assign_client', {
    p_business: input.businessId, p_lead: input.clientId,
    p_assignee: input.assigneeId, p_actor: input.actorId,
  })
}
