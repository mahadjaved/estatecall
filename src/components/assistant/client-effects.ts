'use client'

/**
 * Applies the server's `ClientEffect` list in the browser (section 5.4).
 *
 * The model never supplies a raw URL or a free value: `navigate` carries one
 * of the search registry's destinations and `preference` carries a key with
 * a validated value, both already checked on the server.
 */

import type { ClientEffect, PreferenceKey } from '@/lib/assistant/types'
import { persistCompactMode } from '@/hooks/use-compact-mode'
import { persistDockMode } from '@/hooks/use-dock-mode'
import { persistStickySidebar } from '@/hooks/use-sticky-sidebar'
import { invalidateBusinessAccess } from '@/hooks/use-business-access'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import {
  ACCENT_STORAGE_KEY,
  applyAccentToDocument,
  parseAccent,
  serializeAccent,
} from '@/lib/themes'
import {
  applyFontToDocument,
  FONT_PREFERENCE_EVENT,
  FONT_STORAGE_KEY,
  parseFont,
} from '@/lib/fonts'
import { THEME_PREFERENCE_EVENT } from '@/components/theme-provider'

/** `estatecall:sidebar-preference` carries `collapsed` (see sidebar.tsx). */
const SIDEBAR_PREFERENCE_EVENT = 'estatecall:sidebar-preference'
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'estatecall_sidebar_collapsed'
const ACCENT_PREFERENCE_EVENT = 'estatecall:accent-preference'

type Navigator = (href: string) => void

let registeredNavigator: Navigator | null = null

/**
 * The dashboard router registers itself so a non-component (the send hook)
 * can still navigate. Returns an unregister function.
 */
export function registerAssistantNavigator(navigate: Navigator): () => void {
  registeredNavigator = navigate
  return () => {
    if (registeredNavigator === navigate) registeredNavigator = null
  }
}

function applyBooleanPreference(key: PreferenceKey, value: string): void {
  const next = value === 'true'
  switch (key) {
    case 'compact_mode':
      persistCompactMode(next)
      saveDashboardPreference({ compact_mode: next })
      break
    case 'dock_navigation':
      persistDockMode(next)
      saveDashboardPreference({ dock_mode: next })
      break
    case 'sticky_sidebar':
      persistStickySidebar(next)
      saveDashboardPreference({ sidebar_sticky: next })
      break
    case 'sidebar_collapsed':
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next))
      } catch {}
      window.dispatchEvent(new CustomEvent(SIDEBAR_PREFERENCE_EVENT, { detail: next }))
      saveDashboardPreference({ sidebar_collapsed: next })
      break
    default:
      break
  }
}

function applyPreference(key: PreferenceKey, value: string): void {
  switch (key) {
    case 'theme':
      window.dispatchEvent(new CustomEvent(THEME_PREFERENCE_EVENT, { detail: value }))
      saveDashboardPreference({ theme: value })
      break
    case 'accent': {
      const accent = parseAccent(value)
      const serialized = serializeAccent(accent)
      applyAccentToDocument(accent)
      try {
        localStorage.setItem(ACCENT_STORAGE_KEY, serialized)
      } catch {}
      window.dispatchEvent(new CustomEvent(ACCENT_PREFERENCE_EVENT, { detail: serialized }))
      saveDashboardPreference({ accent: serialized })
      break
    }
    case 'font': {
      const font = parseFont(value)
      applyFontToDocument(font)
      try {
        localStorage.setItem(FONT_STORAGE_KEY, font)
      } catch {}
      window.dispatchEvent(new CustomEvent(FONT_PREFERENCE_EVENT, { detail: font }))
      saveDashboardPreference({ font })
      break
    }
    default:
      applyBooleanPreference(key, value)
      break
  }
}

/**
 * Apply every effect of one reply, in order. Navigation is skipped (not
 * failed) when no router has registered — e.g. during a test render.
 */
export function applyClientEffects(effects: readonly ClientEffect[]): void {
  if (typeof window === 'undefined') return
  for (const effect of effects) {
    switch (effect.type) {
      case 'preference':
        applyPreference(effect.key, effect.value)
        break
      case 'navigate':
        registeredNavigator?.(effect.href)
        break
      case 'data-changed':
        window.dispatchEvent(
          new CustomEvent('estatecall:data-changed', { detail: { entity: effect.entity } })
        )
        break
      case 'access-changed':
        invalidateBusinessAccess()
        break
    }
  }
}
