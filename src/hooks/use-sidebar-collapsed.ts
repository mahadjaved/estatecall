'use client'

import { useEffect, useState } from 'react'

const STORAGE_KEY = 'estatecall_sidebar_collapsed'

/**
 * Reactive mirror of the sidebar's collapsed state.
 *
 * The sidebar owns the source of truth (local state + the
 * `estatecall:sidebar-preference` window event + the
 * `estatecall_sidebar_collapsed` localStorage key). This hook lets sibling
 * layout pieces — e.g. the main content column — stay in sync so they can
 * adjust their spacing when the sidebar collapses, without lifting state.
 */
export function useSidebarCollapsed(): boolean {
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    const read = () => {
      try {
        return localStorage.getItem(STORAGE_KEY) === 'true'
      } catch {
        return false
      }
    }

    setCollapsed(read())

    const onPreference = (event: Event) => {
      setCollapsed(Boolean((event as CustomEvent<boolean>).detail))
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setCollapsed(event.newValue === 'true')
    }

    window.addEventListener('estatecall:sidebar-preference', onPreference)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('estatecall:sidebar-preference', onPreference)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return collapsed
}
