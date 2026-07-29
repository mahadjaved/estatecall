'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  EMPTY_PERMISSIONS,
  hasPermission,
  type PermissionAccess,
  type PermissionKey,
  type PermissionSet,
} from '@/lib/permissions'

export interface BusinessAccessState {
  userId: string | null
  businessId: string | null
  businessName: string | null
  isOwner: boolean
  permissions: PermissionSet
}

const EMPTY_STATE: BusinessAccessState = {
  userId: null,
  businessId: null,
  businessName: null,
  isOwner: false,
  permissions: { ...EMPTY_PERMISSIONS },
}

let cache: BusinessAccessState | null = null
let inflight: Promise<BusinessAccessState> | null = null
const listeners = new Set<(state: BusinessAccessState | null) => void>()

async function load(): Promise<BusinessAccessState> {
  if (cache) return cache
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const response = await fetch('/api/account/access', { cache: 'no-store' })
      if (!response.ok) return EMPTY_STATE
      const json = await response.json()
      const next: BusinessAccessState = {
        userId: json.user_id ?? null,
        businessId: json.business_id ?? null,
        businessName: json.business_name ?? null,
        isOwner: json.is_owner === true,
        permissions: { ...EMPTY_PERMISSIONS, ...(json.permissions || {}) },
      }
      cache = next
      return next
    } catch {
      return EMPTY_STATE
    } finally {
      inflight = null
    }
  })()

  return inflight
}

export function invalidateBusinessAccess() {
  cache = null
  listeners.forEach((listener) => listener(null))
}

export function useBusinessAccess() {
  const [state, setState] = useState<BusinessAccessState | null>(cache)
  const [loading, setLoading] = useState(cache === null)

  const refresh = useCallback(async (silent = false) => {
    cache = null
    if (!silent) setLoading(true)
    const next = await load()
    setState(next)
    setLoading(false)
    listeners.forEach((listener) => listener(next))
  }, [])

  useEffect(() => {
    let active = true
    const listener = (next: BusinessAccessState | null) => {
      if (!active) return
      if (next) {
        setState(next)
        setLoading(false)
      } else {
        setLoading(true)
        void load().then((loaded) => {
          if (active) {
            setState(loaded)
            setLoading(false)
          }
        })
      }
    }
    listeners.add(listener)

    if (!state) {
      void load().then((next) => {
        if (active) {
          setState(next)
          setLoading(false)
        }
      })
    }

    return () => {
      active = false
      listeners.delete(listener)
    }
  }, [state])

  const accessFor = useCallback(
    (key: PermissionKey): PermissionAccess => {
      if (state?.isOwner) return 'full'
      return state?.permissions[key] ?? 'none'
    },
    [state]
  )

  const can = useCallback(
    (key: PermissionKey, minimum: 'view' | 'full' = 'view') =>
      state?.isOwner === true || hasPermission(state?.permissions, key, minimum),
    [state]
  )

  return {
    ...EMPTY_STATE,
    ...(state || {}),
    loading,
    refresh,
    accessFor,
    can,
  }
}

export function useModuleAccess(key: PermissionKey) {
  const access = useBusinessAccess()
  const level = access.accessFor(key)
  return {
    ...access,
    access: level,
    canView: level === 'view' || level === 'full',
    canEdit: level === 'full',
  }
}
