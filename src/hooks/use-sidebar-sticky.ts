'use client'

import { useEffect, useState } from 'react'

export const STICKY_SIDEBAR_STORAGE_KEY = 'estatecall_sidebar_sticky'
export const STICKY_SIDEBAR_PREFERENCE_EVENT = 'estatecall:sidebar-sticky-preference'

/**
 * Reactive mirror of the dashboard's "sticky sidebar" preference (Settings →
 * Experimental).
 *
 * Follows the exact same contract as `useSidebarCollapsed`: localStorage is
 * the source of truth, and changes are broadcast on a window event so the
 * layout pieces (the sidebar panel itself, and any sibling that needs to know)
 * stay in sync without lifting state.
 *
 * When on, the sidebar stops floating as a rounded inset card and becomes a
 * normal, full-height sidebar stuck to the viewport edge.
 */
export function useSidebarSticky(): boolean {
  const [sticky, setSticky] = useState(false)

  useEffect(() => {
    const read = () => {
      try {
        return localStorage.getItem(STICKY_SIDEBAR_STORAGE_KEY) === 'true'
      } catch {
        return false
      }
    }

    setSticky(read())

    const onPreference = (event: Event) => {
      setSticky(Boolean((event as CustomEvent<boolean>).detail))
    }

    window.addEventListener(STICKY_SIDEBAR_PREFERENCE_EVENT, onPreference)
    return () => window.removeEventListener(STICKY_SIDEBAR_PREFERENCE_EVENT, onPreference)
  }, [])

  return sticky
}

/** Persist + broadcast the sticky-sidebar preference. */
export function setSidebarSticky(value: boolean) {
  try {
    localStorage.setItem(STICKY_SIDEBAR_STORAGE_KEY, String(value))
  } catch {
    /* storage blocked — the change just won't survive a reload */
  }
  window.dispatchEvent(new CustomEvent(STICKY_SIDEBAR_PREFERENCE_EVENT, { detail: value }))
}
