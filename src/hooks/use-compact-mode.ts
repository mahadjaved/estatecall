'use client'

import { useEffect, useState } from 'react'

export const COMPACT_MODE_STORAGE_KEY = 'estatecall_compact_mode'
export const COMPACT_MODE_EVENT = 'estatecall:compact-mode-preference'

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
