'use client'

import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  brandName: string | null
  isOwner: boolean
  permissions: PermissionSet
}

const EMPTY_STATE: BusinessAccessState = {
  userId: null,
  businessId: null,
  businessName: null,
  brandName: null,
  isOwner: false,
  permissions: EMPTY_PERMISSIONS,
}

const REFRESH_EVENT = 'estatecall:business-access-changed'
const FOCUS_REFRESH_MS = 30_000
const AccessContext = createContext({
  state: EMPTY_STATE,
  loading: false,
  refresh: (_silent?: boolean): Promise<void> => Promise.resolve(),
})

export function invalidateBusinessAccess() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(REFRESH_EVENT))
}

export function BusinessAccessProvider({ initialAccess, children }: {
  initialAccess: BusinessAccessState
  children: ReactNode
}) {
  const [state, setState] = useState(initialAccess)
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)
  const checkedAt = useRef(0)

  const refresh = useCallback(async (silent = false) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    if (!silent) setLoading(true)

    try {
      const response = await fetch('/api/account/access', { cache: 'no-store', signal: controller.signal })
      if (controller.signal.aborted) return
      if (response.status === 401 || response.status === 403) {
        setState(EMPTY_STATE)
        return
      }
      if (!response.ok) return
      const next = await response.json()
      if (controller.signal.aborted) return
      if (next.user_id !== initialAccess.userId) {
        setState(EMPTY_STATE)
        return
      }
      setState({
        userId: next.user_id,
        businessId: next.business_id,
        businessName: next.business_name,
        brandName: next.business_id === initialAccess.businessId ? initialAccess.brandName : null,
        isOwner: next.is_owner === true,
        permissions: { ...EMPTY_PERMISSIONS, ...next.permissions },
      })
    } catch {
      // Keep the last verified UI state on a transient network failure.
    } finally {
      if (request.current === controller) {
        request.current = null
        checkedAt.current = Date.now()
        setLoading(false)
      }
    }
  }, [initialAccess])

  useEffect(() => {
    setState(initialAccess)
    setLoading(false)
    checkedAt.current = Date.now()
    const onFocus = () => {
      if (!request.current && Date.now() - checkedAt.current >= FOCUS_REFRESH_MS) void refresh(true)
    }
    const onChange = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    window.addEventListener(REFRESH_EVENT, onChange)
    return () => {
      request.current?.abort()
      request.current = null
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(REFRESH_EVENT, onChange)
    }
  }, [initialAccess, refresh])

  const value = useMemo(() => ({ state, loading, refresh }), [state, loading, refresh])
  return createElement(AccessContext.Provider, { value }, children)
}

export function useBusinessAccess() {
  const { state, loading, refresh } = useContext(AccessContext)
  const accessFor = useCallback(
    (key: PermissionKey): PermissionAccess => state.isOwner ? 'full' : state.permissions[key] ?? 'none',
    [state]
  )
  const can = useCallback(
    (key: PermissionKey, minimum: 'view' | 'full' = 'view') =>
      state.isOwner || hasPermission(state.permissions, key, minimum),
    [state]
  )
  return { ...state, loading, refresh, accessFor, can }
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
