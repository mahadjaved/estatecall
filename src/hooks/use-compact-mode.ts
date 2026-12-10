'use client'

import { useEffect, useState } from 'react'

export const COMPACT_MODE_STORAGE_KEY = 'estatecall_compact_mode'
export const COMPACT_MODE_EVENT = 'estatecall:compact-mode-preference'

/**
 * Apply compact mode for this tab (and any listener), mirroring
 * `persistDockMode()`. Extracted from `compact-mode.setting.tsx` so the
 * Settings toggle and the assistant's `set_display_preference` share one
 * code path (section 5.4).
 */
export function persistCompactMode(value: boolean) {
  try {
    localStorage.setItem(COMPACT_MODE_STORAGE_KEY, String(value))
  } catch {}
  if (typeof document !== 'undefined') {
    if (value) {
      document.documentElement.setAttribute('data-compact', 'true')
    } else {
      document.documentElement.removeAttribute('data-compact')
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(COMPACT_MODE_EVENT, { detail: value }))
  }
}

export function useCompactMode(): boolean {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const read = () => {
      try {
        return localStorage.getItem(COMPACT_MODE_STORAGE_KEY) === 'true'
      } catch {
        return false
      }
    }

    setCompact(read())

    const onPreference = (event: Event) => {
      setCompact(Boolean((event as CustomEvent<boolean>).detail))
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === COMPACT_MODE_STORAGE_KEY) setCompact(event.newValue === 'true')
    }

    window.addEventListener(COMPACT_MODE_EVENT, onPreference)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(COMPACT_MODE_EVENT, onPreference)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return compact
}
