import { createClient } from '@/lib/supabase/server'
import { getAccessibleBusiness, type BusinessRole } from '@/lib/business/access'
import type { PermissionSet } from '@/lib/permissions'

export interface AuthedBusiness {
  userId: string
  businessId: string
  businessName: string
  role: BusinessRole
  permissions: PermissionSet
  isOwner: boolean
}

/**
 * Resolve the signed-in user's business for dashboard-only endpoints.
 * Supports both the original owner account and invited team members.
 */
export async function getAuthedBusiness(): Promise<AuthedBusiness | null> {
  const supabase = await createClient()
  if (!supabase) return null

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const business = await getAccessibleBusiness(supabase, user, 'id, name, slug')
  if (!business) return null

  return {
    userId: user.id,
    businessId: business.id,
    businessName: business.name,
    role: business.role,
    permissions: business.permissions,
    isOwner: business.isOwner,
  }
}
