'use client'

/**
 * Resolve the signed-in user's role in the active workspace.
 *
 * Ported from wacrm's `useAuth().accountRole` (they keep the role on
 * the profile row loaded by their auth hook; we have no such hook, so
 * this reads the roster endpoint, which already returns
 * `current_role`).
 *
 * The result is cached per module for the lifetime of the tab: the
 * role changes only when an admin edits it, at which point the
 * affected user's next full page load picks it up. Every consumer
 * mounting its own fetch would otherwise fire one request per gated
 * control.
 */

import { useEffect, useState } from 'react'
import type { BusinessRole } from '@/lib/business/access'

interface RoleState {
  role: BusinessRole | null
  userId: string | null
}

let cache: RoleState | null = null
let inflight: Promise<RoleState> | null = null

async function loadRole(): Promise<RoleState> {
  if (cache) return cache
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const res = await fetch('/api/account/access', { cache: 'no-store' })
      if (!res.ok) return { role: null, userId: null }
      const json = (await res.json()) as {
        is_owner?: boolean
        user_id?: string
      }
      const state: RoleState = {
        // Compatibility only: granular permissions are authoritative.
        role: json.is_owner ? 'owner' : 'agent',
        userId: json.user_id ?? null,
      }
      cache = state
      return state
    } catch {
      return { role: null, userId: null }
    } finally {
      inflight = null
    }
  })()

  return inflight
}

/** Drop the cached role — call after a role change lands. */
export function invalidateBusinessRole() {
  cache = null
}

export function useBusinessRole(): {
  role: BusinessRole | null
  userId: string | null
  loading: boolean
} {
  const [state, setState] = useState<RoleState | null>(cache)
  const [loading, setLoading] = useState(cache === null)

  useEffect(() => {
    let active = true
    if (cache) {
      setState(cache)
      setLoading(false)
      return
    }
    loadRole().then((next) => {
      if (!active) return
      setState(next)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  return { role: state?.role ?? null, userId: state?.userId ?? null, loading }
}
