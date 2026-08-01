'use client'

import { useEffect } from 'react'
import { useTheme } from 'next-themes'
import { ACCENT_STORAGE_KEY, applyAccentToDocument, parseAccent } from '@/lib/themes'
import {
  applyFontToDocument,
  parseFont,
  FONT_PREFERENCE_EVENT,
  FONT_STORAGE_KEY,
} from '@/lib/fonts'

/** Hydrates user-scoped preferences whenever an authenticated dashboard opens. */
export function DashboardPreferencesSync() {
  const { setTheme } = useTheme()

  useEffect(() => {
    let active = true
    fetch('/api/account/preferences', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((json) => {
        if (!active || !json?.preferences) return
        const preferences = json.preferences

        // Theme: next-themes owns the live, instant theme via localStorage, so
        // we only adopt the server's saved theme when there is no explicit
        // local preference (first visit / cross-device). This prevents a slow
        // server response from clobbering the mode the user just picked and
        // causing the brief "flips back then reverts" flicker.
        const storedTheme =
          typeof window !== 'undefined' ? window.localStorage.getItem('estatecall-theme') : null
        const localTheme =
          storedTheme && ['light', 'dark'].includes(storedTheme) ? storedTheme : null
        if (
          preferences.theme &&
          ['light', 'dark'].includes(preferences.theme) &&
          !localTheme
        ) {
          setTheme(preferences.theme)
        }

        if (preferences.accent) {
          try { localStorage.setItem(ACCENT_STORAGE_KEY, preferences.accent) } catch {}
          applyAccentToDocument(parseAccent(preferences.accent))
          window.dispatchEvent(new CustomEvent('estatecall:accent-preference', { detail: preferences.accent }))
        }
        if (preferences.font) {
          const font = parseFont(preferences.font)
          try { localStorage.setItem(FONT_STORAGE_KEY, font) } catch {}
          applyFontToDocument(font)
          window.dispatchEvent(new CustomEvent(FONT_PREFERENCE_EVENT, { detail: font }))
        }
        if (typeof preferences.sidebar_collapsed === 'boolean') {
          try { localStorage.setItem('estatecall_sidebar_collapsed', String(preferences.sidebar_collapsed)) } catch {}
          window.dispatchEvent(new CustomEvent('estatecall:sidebar-preference', { detail: preferences.sidebar_collapsed }))
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [setTheme])

  return null
}

export function saveDashboardPreference(patch: Record<string, unknown>) {
  void fetch('/api/account/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).catch(() => {})
}
