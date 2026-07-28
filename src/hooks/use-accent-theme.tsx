'use client'

/**
 * Accent color theme hook — mirrors wacrm's `src/hooks/use-theme.tsx`
 * shape (mode is handled separately, by `next-themes`; this only ever
 * touches `data-accent` on `<html>`, independent of light/dark).
 *
 * Persisted to `localStorage` only, same as wacrm — an accent choice is a
 * single CSS attribute swap with nothing to roll back, so there's no
 * server round trip and no save button.
 */

import { useCallback, useEffect, useState } from 'react'
import { ACCENT_STORAGE_KEY, DEFAULT_ACCENT, isAccentId, type AccentId } from '@/lib/themes'

function applyAccent(accent: AccentId) {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute('data-accent', accent)
}

export function useAccentTheme(): { accent: AccentId; setAccent: (next: AccentId) => void } {
  const [accent, setAccentState] = useState<AccentId>(DEFAULT_ACCENT)

  useEffect(() => {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem(ACCENT_STORAGE_KEY) : null
    const initial = isAccentId(stored) ? stored : DEFAULT_ACCENT
    setAccentState(initial)
    applyAccent(initial)
  }, [])

  const setAccent = useCallback((next: AccentId) => {
    setAccentState(next)
    applyAccent(next)
    try {
      window.localStorage.setItem(ACCENT_STORAGE_KEY, next)
    } catch {
      // localStorage can throw in private-browsing / storage-restricted
      // contexts; the accent still applies for this session.
    }
  }, [])

  return { accent, setAccent }
}
