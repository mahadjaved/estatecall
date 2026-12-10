import type { SupabaseClient, User } from '@supabase/supabase-js'
import {
  legacyPermissionsForRole,
  normalizePermissions,
  type PermissionSet,
} from '@/lib/permissions'

/**
 * Roles are retained only as an internal ownership/migration detail. Product
 * access is page-permission based; no non-owner role is exposed in invites.
 */
export type BusinessRole = 'owner' | 'admin' | 'agent' | 'viewer'

export interface AccessibleBusiness {
  id: string
  name: string
  slug?: string | null
  brand_name?: string | null
  role: BusinessRole
  permissions: PermissionSet
  isOwner: boolean
}

function normalizeBusiness(
  row: any,
  role: BusinessRole,
  rawPermissions?: unknown
): AccessibleBusiness | null {
  if (!row?.id) return null
  const isOwner = role === 'owner'
  const permissions = rawPermissions && typeof rawPermissions === 'object'
    ? normalizePermissions(rawPermissions, isOwner)
    : isOwner
      ? normalizePermissions({}, true)
      : legacyPermissionsForRole(role)
  return {
    id: row.id,
    name: row.name || 'My Business',
    slug: row.slug ?? null,
    brand_name: row.brand_name ?? null,
    role,
    permissions,
    isOwner,
  }
}

/**
 * Columns the normalization below cannot live without. Callers occasionally
 * pass a narrow select (e.g. 'slug, name') which silently produced "no
 * business found" states — always fold the required columns back in.
 */
function withRequiredColumns(select: string): string {
  const columns = select
    .split(',')
    .map((column) => column.trim())
    .filter(Boolean)
  for (const required of ['name', 'id']) {
    if (!columns.includes(required)) columns.unshift(required)
  }
  return columns.join(', ')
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
  select = withRequiredColumns(select)

  // Membership first. `business_members` carries an owner row for every
  // business (backfilled + kept current by the
  // `businesses_ensure_owner_member` trigger), so this single query
  // resolves the *real* role — owner, admin, agent, or viewer.
  //
  // Ordering by joined_at picks the workspace the user has belonged to
  // longest, which for an owner is their own business.
  const { data: memberships, error: membershipError } = await supabase
    .from('business_members')
    .select(`role, permissions, is_active, joined_at, businesses(${select})`)
    .eq('user_id', user.id)
    .eq('is_active', true)
    .order('joined_at', { ascending: true })

  const withoutBrand = select.split(',').map(column => column.trim()).filter(column => column !== 'brand_name').join(', ')
  if (withoutBrand !== select && membershipError?.code === '42703' && membershipError.message.includes('brand_name')) {
    return getAccessibleBusiness(supabase, user, withoutBrand)
  }

  const rows = (memberships as any[] | null) ?? []
  if (rows.length > 0) {
    // Prefer the highest-privileged membership when a user belongs to
    // several workspaces, so an owner never lands in their viewer-only
    // workspace by accident.
    const best = rows
      .filter((row) => row?.businesses)
      .sort((a, b) => roleRank(b.role as BusinessRole) - roleRank(a.role as BusinessRole))[0]

    if (best) {
      const business = Array.isArray(best.businesses) ? best.businesses[0] : best.businesses
      const normalized = normalizeBusiness(
        business,
        (isBusinessRole(best.role) ? best.role : 'agent') as BusinessRole,
        best.permissions
      )
      if (normalized) return normalized
    }
  }

  // Fallback for a deployment where add_team_access.sql has not been
  // applied yet (no membership rows at all): the legacy owner lookup.
  const { data: owned, error: ownerError } = await supabase
    .from('businesses')
    .select(select)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (withoutBrand !== select && ownerError?.code === '42703' && ownerError.message.includes('brand_name')) {
    return getAccessibleBusiness(supabase, user, withoutBrand)
  }

  return normalizeBusiness(owned, 'owner')
}

// ============================================================
// Role hierarchy
//
// Mirrors `public.business_role_rank()` in add_team_access.sql — the
// same CASE expression `is_business_member(business_id, min_role)`
// uses. Server-side TypeScript guards and database-side RLS therefore
// speak the same language, and a role-policy change is a one-file
// diff on each side.
// ============================================================

/** Every valid role, lowest privilege first. */
export const BUSINESS_ROLES: readonly BusinessRole[] = ['viewer', 'agent', 'admin', 'owner'] as const

/** Numeric rank. Higher = more privileged. Mirrors the SQL CASE. */
export function roleRank(role: BusinessRole | null | undefined): number {
  switch (role) {
    case 'owner':
      return 4
    case 'admin':
      return 3
    case 'agent':
      return 2
    case 'viewer':
      return 1
    default:
      return 0
  }
}

/** True iff `role` is at least as privileged as `min`. */
export function hasMinRole(role: BusinessRole | null | undefined, min: BusinessRole): boolean {
  return roleRank(role) >= roleRank(min)
}

/** Type-narrow an unknown value into a valid role. */
export function isBusinessRole(value: unknown): value is BusinessRole {
  return typeof value === 'string' && (BUSINESS_ROLES as readonly string[]).includes(value)
}

// ============================================================
// Capability predicates
//
// Every UI gate and API route guard calls one of these rather than
// comparing role strings inline, so adding a capability is one new
// predicate plus one call-site change per consumer.
// ============================================================

/** Owner / admin: invite, remove, change roles. */
export function canManageTeam(role: BusinessRole | null | undefined) {
  return hasMinRole(role, 'admin')
}

/** Owner / admin: edit business-wide settings (WhatsApp config, AI config,
 *  website, widget, business profile). Excludes per-user settings. */
export function canEditBusiness(role: BusinessRole | null | undefined) {
  return hasMinRole(role, 'admin')
}

/** Owner / admin / agent: write operational data — send messages, create
 *  contacts and tickets, edit flows. Viewers are read-only. */
export function canEditOperationalData(role: BusinessRole | null | undefined) {
  return hasMinRole(role, 'agent')
}

/** Viewer: read-only everywhere. A positive predicate so UI gates read
 *  naturally without inverting `canEditOperationalData`. */
export function isReadOnly(role: BusinessRole | null | undefined) {
  return role === 'viewer'
}

/** Owner only: hand the workspace to another member. */
export function canTransferOwnership(role: BusinessRole | null | undefined) {
  return role === 'owner'
}

/** Owner only: irreversible destructive operations on the workspace. */
export function canDeleteBusiness(role: BusinessRole | null | undefined) {
  return role === 'owner'
}
