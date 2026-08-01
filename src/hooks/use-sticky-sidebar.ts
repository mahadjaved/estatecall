'use client'

import { useEffect, useState } from 'react'

export const STICKY_SIDEBAR_STORAGE_KEY = 'estatecall_sidebar_sticky'
export const STICKY_SIDEBAR_EVENT = 'estatecall:sticky-sidebar-preference'

/**
 * Reactive mirror of the sidebar's sticky mode.
 *
 * Same contract as `useSidebarCollapsed` — localStorage + window custom event
 * + storage event across tabs. Defaults to false (floating panel) when no
 * value is stored.
 */
export function useStickySidebar(): boolean {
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
    const onStorage = (event: StorageEvent) => {
      if (event.key === STICKY_SIDEBAR_STORAGE_KEY) {
        setSticky(event.newValue === 'true')
      }
    }

    window.addEventListener(STICKY_SIDEBAR_EVENT, onPreference)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(STICKY_SIDEBAR_EVENT, onPreference)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return sticky
}

export function persistStickySidebar(value: boolean) {
  try {
    localStorage.setItem(STICKY_SIDEBAR_STORAGE_KEY, String(value))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(
    new CustomEvent(STICKY_SIDEBAR_EVENT, { detail: value })
  )
}
