'use client'

import { useEffect, useState } from 'react'

export const DOCK_MODE_STORAGE_KEY = 'estatecall_dock_mode'
export const DOCK_MODE_EVENT = 'estatecall:dock-mode-preference'

export function persistDockMode(value: boolean) {
  try {
    localStorage.setItem(DOCK_MODE_STORAGE_KEY, String(value))
  } catch {}
  if (typeof document !== 'undefined') {
    if (value) {
      document.documentElement.setAttribute('data-dock', 'true')
    } else {
      document.documentElement.removeAttribute('data-dock')
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DOCK_MODE_EVENT, { detail: value }))
  }
}

export function useDockMode(): boolean {
  const [dock, setDock] = useState(false)

  useEffect(() => {
    const read = () => {
      try {
        return localStorage.getItem(DOCK_MODE_STORAGE_KEY) === 'true'
      } catch {
        return false
      }
    }

    const initial = read()
    setDock(initial)
    if (initial) {
      document.documentElement.setAttribute('data-dock', 'true')
    } else {
      document.documentElement.removeAttribute('data-dock')
    }

    const onPreference = (event: Event) => {
      setDock(Boolean((event as CustomEvent<boolean>).detail))
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === DOCK_MODE_STORAGE_KEY) {
        const next = event.newValue === 'true'
        setDock(next)
        if (next) {
          document.documentElement.setAttribute('data-dock', 'true')
        } else {
          document.documentElement.removeAttribute('data-dock')
        }
      }
    }

    window.addEventListener(DOCK_MODE_EVENT, onPreference)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(DOCK_MODE_EVENT, onPreference)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  return dock
}
