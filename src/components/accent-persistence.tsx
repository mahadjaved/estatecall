'use client'

/**
 * Keeps the chosen accent applied across light/dark switches.
 *
 * The accent is expressed as inline custom properties on `<html>` (plus a
 * `monochrome` class for the grayscale option). next-themes changes the theme
 * by rewriting that same element's `class` attribute, and `enableColorScheme`
 * additionally writes `style.colorScheme` — so the accent state and the theme
 * state share one element and one style attribute.
 *
 * Anything that rebuilds those attributes can drop the accent, which showed up
 * as "switching mode resets my accent to teal". Rather than depend on the
 * ordering of two independent writers, this observes `<html>` and re-asserts
 * the stored accent whenever `class` changes and the accent has actually gone
 * missing. Idempotent, and a no-op in the normal case.
 */

import { useEffect } from 'react'
import {
  ACCENT_STORAGE_KEY,
  applyAccentToDocument,
  parseAccent,
  shouldUseMonochromeForHex,
  type AccentValue,
} from '@/lib/themes'

/** Is the DOM currently showing the accent this value describes? */
function isApplied(value: AccentValue, root: HTMLElement): boolean {
  if (value.kind === 'monochrome' || shouldUseMonochromeForHex(value.hex)) {
    return root.classList.contains('monochrome')
  }
  // A colored accent must own --primary inline and must not be grayscale.
  return (
    !root.classList.contains('monochrome') &&
    root.style.getPropertyValue('--primary').trim().length > 0
  )
}

export function AccentPersistence() {
  useEffect(() => {
    const root = document.documentElement

    const reassert = () => {
      let stored: string | null = null
      try {
        stored = window.localStorage.getItem(ACCENT_STORAGE_KEY)
      } catch {
        return
      }
      if (!stored) return
      const value = parseAccent(stored)
      if (!isApplied(value, root)) applyAccentToDocument(value)
    }

    const observer = new MutationObserver((mutations) => {
      // Only react to the attributes next-themes touches.
      if (mutations.some((m) => m.attributeName === 'class' || m.attributeName === 'style')) {
        reassert()
      }
    })
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'style'] })

    // Cover the initial paint too, in case hydration raced the boot script.
    reassert()

    return () => observer.disconnect()
  }, [])

  return null
}
