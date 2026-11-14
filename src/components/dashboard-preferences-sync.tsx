'use client'

import { useEffect, useRef } from 'react'
import { useTheme } from 'next-themes'
import { ACCENT_STORAGE_KEY, applyAccentToDocument, parseAccent } from '@/lib/themes'
import {
  applyFontToDocument,
  parseFont,
  FONT_PREFERENCE_EVENT,
  FONT_STORAGE_KEY,
} from '@/lib/fonts'
import {
  DOCK_MODE_STORAGE_KEY,
  persistDockMode,
} from '@/hooks/use-dock-mode'

/**
 * Hydrates user-scoped preferences once per dashboard session.
 *
 * "Once" is load-bearing. next-themes rebuilds its `setTheme` callback every
 * time the theme changes (its deps are `[theme]`), so an effect that lists
 * `setTheme` as a dependency re-runs on every light/dark toggle. This one
 * re-fetched the server's preferences and re-applied the *stored* accent,
 * which threw away an accent the user had just picked and had not been
 * persisted yet — the "switching mode resets my accent to teal" bug.
 *
 * The fetch is therefore guarded by a ref and the dependency array is empty:
 * this is startup hydration, not a subscription. Live updates already travel
 * through the `estatecall:accent-preference` / font events.
 */
export function DashboardPreferencesSync() {
  const { setTheme } = useTheme()
  // Kept in a ref so the effect can call the latest setter without listing it
  // as a dependency.
  const setThemeRef = useRef(setTheme)
  setThemeRef.current = setTheme
  const hydrated = useRef(false)

  useEffect(() => {
    if (hydrated.current) return
    hydrated.current = true

    let active = true
    fetch('/api/account/preferences', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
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
        if (preferences.theme && ['light', 'dark'].includes(preferences.theme) && !localTheme) {
          setThemeRef.current(preferences.theme)
        }

        // Accent / font: same reasoning as the theme. A value already in
        // localStorage is what the user last chose in this browser, so the
        // server copy only fills a gap rather than overwriting it.
        const storedAccent =
          typeof window !== 'undefined' ? window.localStorage.getItem(ACCENT_STORAGE_KEY) : null
        if (preferences.accent && !storedAccent) {
          try {
            localStorage.setItem(ACCENT_STORAGE_KEY, preferences.accent)
          } catch {}
          applyAccentToDocument(parseAccent(preferences.accent))
          window.dispatchEvent(
            new CustomEvent('estatecall:accent-preference', { detail: preferences.accent })
          )
        }

        const storedFont =
          typeof window !== 'undefined' ? window.localStorage.getItem(FONT_STORAGE_KEY) : null
        if (preferences.font && !storedFont) {
          const font = parseFont(preferences.font)
          try {
            localStorage.setItem(FONT_STORAGE_KEY, font)
          } catch {}
          applyFontToDocument(font)
          window.dispatchEvent(new CustomEvent(FONT_PREFERENCE_EVENT, { detail: font }))
        }

        if (typeof preferences.sidebar_collapsed === 'boolean') {
          try {
            localStorage.setItem(
              'estatecall_sidebar_collapsed',
              String(preferences.sidebar_collapsed)
            )
          } catch {}
          window.dispatchEvent(
            new CustomEvent('estatecall:sidebar-preference', {
              detail: preferences.sidebar_collapsed,
            })
          )
        }

        if (typeof preferences.sidebar_sticky === 'boolean') {
          try {
            localStorage.setItem(
              'estatecall_sidebar_sticky',
              String(preferences.sidebar_sticky)
            )
          } catch {}
          window.dispatchEvent(
            new CustomEvent('estatecall:sticky-sidebar-preference', {
              detail: preferences.sidebar_sticky,
            })
          )
        }

        if (typeof preferences.compact_mode === 'boolean') {
          try {
            localStorage.setItem(
              'estatecall_compact_mode',
              String(preferences.compact_mode)
            )
          } catch {}
          if (preferences.compact_mode) {
            document.documentElement.setAttribute('data-compact', 'true')
          } else {
            document.documentElement.removeAttribute('data-compact')
          }
          window.dispatchEvent(
            new CustomEvent('estatecall:compact-mode-preference', {
              detail: preferences.compact_mode,
            })
          )
        }

        const storedDock =
          typeof window !== 'undefined' ? window.localStorage.getItem(DOCK_MODE_STORAGE_KEY) : null
        if (typeof preferences.dock_mode === 'boolean' && storedDock === null) {
          persistDockMode(preferences.dock_mode)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  return null
}

export function saveDashboardPreference(patch: Record<string, unknown>) {
  void fetch('/api/account/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).catch(() => {})
}
