import type { SupabaseClient, User } from '@supabase/supabase-js'

export type BusinessRole = 'owner' | 'admin' | 'agent' | 'viewer'

export interface AccessibleBusiness {
  id: string
  name: string
  slug?: string | null
  role: BusinessRole
}

function normalizeBusiness(row: any, role: BusinessRole): AccessibleBusiness | null {
  if (!row?.id) return null
  return {
    id: row.id,
    name: row.name || 'My Business',
    slug: row.slug ?? null,
    role,
  }
}

/**
 * Resolve the dashboard business for the signed-in user.
 *
 * EstateCall originally assumed one owner user per business. Team invites add
 * business_members, so shared users must fall back to membership lookup when
 * they are not the owner. This helper works with browser, SSR, and service
 * clients and intentionally avoids typed generated DB definitions so newly
 * migrated tables do not break older local type files.
 */
export async function getAccessibleBusiness(
  supabase: SupabaseClient | null,
  user: Pick<User, 'id'> | { id: string } | null | undefined,
  select = 'id, name, slug'
): Promise<AccessibleBusiness | null> {
  if (!supabase || !user?.id) return null

  const { data: owned } = await supabase
    .from('businesses')
    .select(select)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  const owner = normalizeBusiness(owned, 'owner')
  if (owner) return owner

  const { data: member } = await supabase
    .from('business_members')
    .select(`role, businesses(${select})`)
    .eq('user_id', user.id)
    .order('joined_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  const business = Array.isArray((member as any)?.businesses)
    ? (member as any).businesses[0]
    : (member as any)?.businesses

  return normalizeBusiness(business, ((member as any)?.role || 'viewer') as BusinessRole)
}

export function canManageTeam(role: BusinessRole | null | undefined) {
  return role === 'owner' || role === 'admin'
}

export function canEditBusiness(role: BusinessRole | null | undefined) {
  return role === 'owner' || role === 'admin'
}

export function canEditOperationalData(role: BusinessRole | null | undefined) {
  return role === 'owner' || role === 'admin' || role === 'agent'
}
