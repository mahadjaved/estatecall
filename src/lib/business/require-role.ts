/**
 * Server-side RBAC guard for API routes.
 *
 * Ported from wacrm's `requireRole()` / `toErrorResponse()` pair in
 * `src/lib/auth/account.ts`, adapted to EstateCall's business/member
 * model.
 *
 * Why this exists: almost every write route in this app uses the
 * service-role Supabase client, which **bypasses RLS**. Without an
 * explicit check, the membership policies in the database protect
 * nothing on those paths — a `viewer` could POST and it would be
 * applied. `requireRole()` re-states the RLS rule at the API layer so
 * both layers enforce the same hierarchy.
 *
 * Usage:
 *
 *   const auth = await requireRole('agent')
 *   if ('response' in auth) return auth.response
 *   // auth.userId / auth.businessId / auth.role are now safe to use
 */

import { NextResponse } from 'next/server'
import { getAuthedBusiness, type AuthedBusiness } from '@/lib/whatsapp/auth'
import { hasMinRole, type BusinessRole } from '@/lib/business/access'
import {
  hasPermission,
  type PermissionAccess,
  type PermissionKey,
} from '@/lib/permissions'

export interface RoleGuardFailure {
  response: NextResponse
}

const ROLE_LABEL: Record<BusinessRole, string> = {
  owner: 'owner',
  admin: 'admin or owner',
  agent: 'agent, admin, or owner',
  viewer: 'member',
}

/**
 * Resolve the caller's business and assert they hold at least `min`.
 *
 * Returns either the resolved `AuthedBusiness` or a `{ response }`
 * envelope the caller returns verbatim. The envelope shape (rather
 * than throwing) keeps route handlers free of try/catch while still
 * making it impossible to forget the check — TypeScript refuses to
 * read `.role` off the union until the failure branch is handled.
 */
export async function requireRole(
  min: BusinessRole
): Promise<AuthedBusiness | RoleGuardFailure> {
  const auth = await getAuthedBusiness()

  if (!auth) {
    return {
      response: NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      ),
    }
  }

  if (!hasMinRole(auth.role, min)) {
    return {
      response: NextResponse.json(
        {
          error: `This action requires the ${ROLE_LABEL[min]} role. Your role is ${auth.role}.`,
          required_role: min,
          your_role: auth.role,
        },
        { status: 403 }
      ),
    }
  }

  return auth
}

/**
 * Resolve the caller and enforce one page's explicit access level. Owners
 * bypass the grid; every Sales Agent is checked against the stored JSON grant.
 */
export async function requirePermission(
  module: PermissionKey,
  minimum: Exclude<PermissionAccess, 'none'> = 'view'
): Promise<AuthedBusiness | RoleGuardFailure> {
  const auth = await getAuthedBusiness()
  if (!auth) {
    return {
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    }
  }
  if (!auth.isOwner && !hasPermission(auth.permissions, module, minimum)) {
    return {
      response: NextResponse.json(
        {
          error: `You do not have ${minimum === 'full' ? 'Full Access' : 'access'} to this page.`,
          permission: module,
          required_access: minimum,
          your_access: auth.permissions[module] ?? 'none',
        },
        { status: 403 }
      ),
    }
  }
  return auth
}

/** Require at least one of several page grants (for shared data such as tags). */
export async function requireAnyPermission(
  modules: readonly PermissionKey[],
  minimum: Exclude<PermissionAccess, 'none'> = 'view'
): Promise<AuthedBusiness | RoleGuardFailure> {
  const auth = await getAuthedBusiness()
  if (!auth) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!auth.isOwner && !modules.some((module) => hasPermission(auth.permissions, module, minimum))) {
    return {
      response: NextResponse.json(
        { error: 'You do not have access to this resource.', permissions: modules, required_access: minimum },
        { status: 403 }
      ),
    }
  }
  return auth
}

/** Owner-only administrative operations: invites, grants and transfers. */
export async function requireOwner(): Promise<AuthedBusiness | RoleGuardFailure> {
  const auth = await getAuthedBusiness()
  if (!auth) {
    return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  if (!auth.isOwner) {
    return {
      response: NextResponse.json(
        { error: 'Only the workspace owner can perform this action.' },
        { status: 403 }
      ),
    }
  }
  return auth
}

/** Narrowing helper so call sites can read as `if (isDenied(auth))`. */
export function isDenied(
  result: AuthedBusiness | RoleGuardFailure
): result is RoleGuardFailure {
  return 'response' in result
}
