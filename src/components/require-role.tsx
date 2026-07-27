'use client'

/**
 * `<RequireRole min="admin">…</RequireRole>` — conditional render for
 * UI gated by workspace role. Ported from wacrm's
 * `src/components/auth/require-role.tsx`.
 *
 * Three states, all fail-closed:
 *   1. loading   → render `fallback`; we don't know the role yet, so
 *                  never flash gated content at an under-privileged user.
 *   2. role ≥ min → render `children`.
 *   3. role < min → render `fallback`.
 *
 * This mirrors the server-side `requireRole(min)` guard in
 * `@/lib/business/require-role`, so client and server gates stay
 * aligned by construction. It is a convenience, not a security
 * boundary — the server guard is the boundary.
 */

import type { ReactNode } from 'react'
import { useBusinessRole } from '@/hooks/use-business-role'
import { hasMinRole, type BusinessRole } from '@/lib/business/access'

interface RequireRoleProps {
  /** Minimum role to render `children`: owner > admin > agent > viewer. */
  min: BusinessRole
  /**
   * Rendered while the role is unknown or below `min`. Defaults to
   * `null` — most call sites just want the control absent. Pass a
   * placeholder when a layout slot would otherwise collapse and
   * re-flow once the role resolves.
   */
  fallback?: ReactNode
  children: ReactNode
}

export function RequireRole({ min, fallback = null, children }: RequireRoleProps) {
  const { role, loading } = useBusinessRole()

  if (loading) return <>{fallback}</>
  if (!role) return <>{fallback}</>
  if (!hasMinRole(role, min)) return <>{fallback}</>

  return <>{children}</>
}

export default RequireRole
