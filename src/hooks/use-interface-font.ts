'use client'

/**
 * Interface font hook.
 *
 * Persists the admin's typeface choice to localStorage, applies it to <html>
 * immediately, and syncs it to the server alongside theme and accent. The
 * cross-tab/cross-component event mirrors the accent hook so a change in
 * Settings is reflected anywhere else the hook is mounted.
 */

import { useCallback, useEffect, useState } from 'react'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import {
  applyFontToDocument,
  parseFont,
  DEFAULT_FONT_ID,
  FONT_PREFERENCE_EVENT,
  FONT_STORAGE_KEY,
  type FontId,
} from '@/lib/fonts'

export function useInterfaceFont(): {
  font: FontId
  setFont: (id: FontId) => void
} {
  const [font, setFontState] = useState<FontId>(DEFAULT_FONT_ID)

  useEffect(() => {
    const stored =
      typeof window !== 'undefined' ? window.localStorage.getItem(FONT_STORAGE_KEY) : null
    const initial = parseFont(stored)
    setFontState(initial)
    applyFontToDocument(initial)

    const sync = (event: Event) => {
      const next = parseFont((event as CustomEvent<string>).detail)
      setFontState(next)
      applyFontToDocument(next)
    }
    window.addEventListener(FONT_PREFERENCE_EVENT, sync)
    return () => window.removeEventListener(FONT_PREFERENCE_EVENT, sync)
  }, [])

  const setFont = useCallback((id: FontId) => {
    const next = parseFont(id)
    setFontState(next)
    applyFontToDocument(next)
    try {
      window.localStorage.setItem(FONT_STORAGE_KEY, next)
    } catch {
      // private browsing / storage restricted — still applies for the session
    }
    window.dispatchEvent(new CustomEvent(FONT_PREFERENCE_EVENT, { detail: next }))
    saveDashboardPreference({ font: next })
  }, [])

  return { font, setFont }
}
