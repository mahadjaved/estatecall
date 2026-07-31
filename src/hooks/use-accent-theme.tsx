'use client'

/**
 * Accent color theme hook.
 *
 * Persists the admin's accent (Teal preset or any custom hex) to
 * localStorage and applies CSS variables before paint via the boot script
 * + this hook. Independent of light/dark mode (`next-themes`).
 */

import { useCallback, useEffect, useState } from 'react'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import {
  ACCENT_STORAGE_KEY,
  applyAccentToDocument,
  normalizeHex,
  parseAccent,
  serializeAccent,
  type AccentValue,
  DEFAULT_ACCENT_HEX,
  DEFAULT_ACCENT_ID,
} from '@/lib/themes'

export function useAccentTheme(): {
  accent: AccentValue
  hex: string
  setPreset: (id: string, hex: string) => void
  setCustomHex: (hex: string) => void
  setMonochrome: () => void
  /** @deprecated kept for any leftover callers */
  setAccent: (next: string) => void
} {
  const [accent, setAccentState] = useState<AccentValue>({
    kind: 'preset',
    id: DEFAULT_ACCENT_ID,
    hex: DEFAULT_ACCENT_HEX,
  })

  useEffect(() => {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem(ACCENT_STORAGE_KEY) : null
    const initial = parseAccent(stored)
    setAccentState(initial)
    applyAccentToDocument(initial)
    const sync = (event: Event) => {
      const next = parseAccent((event as CustomEvent<string>).detail)
      setAccentState(next)
      applyAccentToDocument(next)
    }
    window.addEventListener('estatecall:accent-preference', sync)
    return () => window.removeEventListener('estatecall:accent-preference', sync)
  }, [])

  const commit = useCallback((next: AccentValue) => {
    setAccentState(next)
    applyAccentToDocument(next)
    const serialized = serializeAccent(next)
    try {
      window.localStorage.setItem(ACCENT_STORAGE_KEY, serialized)
    } catch {
      // private browsing / storage restricted — still applies for the session
    }
    window.dispatchEvent(new CustomEvent('estatecall:accent-preference', { detail: serialized }))
    saveDashboardPreference({ accent: serialized })
  }, [])

  const setPreset = useCallback(
    (id: string, hex: string) => {
      commit({ kind: 'preset', id, hex: normalizeHex(hex) || DEFAULT_ACCENT_HEX })
    },
    [commit]
  )

  const setCustomHex = useCallback(
    (hex: string) => {
      const clean = normalizeHex(hex)
      if (!clean) return
      if (clean.toLowerCase() === DEFAULT_ACCENT_HEX.toLowerCase()) {
        commit({ kind: 'preset', id: DEFAULT_ACCENT_ID, hex: DEFAULT_ACCENT_HEX })
        return
      }
      commit({ kind: 'custom', hex: clean })
    },
    [commit]
  )

  const setMonochrome = useCallback(() => {
    commit({ kind: 'monochrome' })
  }, [commit])

  // Back-compat for any code still calling setAccent('teal') etc.
  const setAccent = useCallback(
    (next: string) => {
      commit(parseAccent(next))
    },
    [commit]
  )

  return {
    accent,
    hex: accent.kind === 'monochrome' ? DEFAULT_ACCENT_HEX : accent.hex,
    setPreset,
    setCustomHex,
    setMonochrome,
    setAccent,
  }
}
