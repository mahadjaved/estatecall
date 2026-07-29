import { useEffect } from 'react'
import type { Website } from '@/types'

/**
 * Atelier Design System
 * ---------------------------------------------------------------------------
 * A quiet-luxury design language shared by every public website page.
 *
 *  - Base palette : warm white / greige / near-black charcoal
 *  - Accent       : a single muted metallic (champagne bronze by default),
 *                   used sparingly — eyebrows, icons, hairlines, hovers
 *  - Type         : editorial serif headlines + clean sans body
 *  - Geometry     : sharp 2px radii, hairline borders, 8px spacing grid
 *
 * Two variants, both understated:
 *   atelier — gallery-like warm white   (also: legacy "clarity" / "serenity")
 *   noir    — matte editorial dark      (also: legacy "pulse")
 */

export interface SiteTheme {
  /** template variant name */
  variant: 'atelier' | 'noir'
  dark: boolean
  /** page background — warm white or matte near-black */
  bg: string
  /** card / raised surface */
  surface: string
  /** secondary surface (alternating sections) */
  raised: string
  /** primary text — charcoal or warm white */
  text: string
  /** secondary text */
  muted: string
  /** tertiary text, captions */
  faint: string
  /** hairline borders */
  hairline: string
  /** the single muted accent (from website.primary_color) */
  accent: string
  /** accent at low alpha for quiet fills */
  accentSoft: string
  /** body font family (user-selected) */
  bodyFont: string
  /** paired editorial serif for headlines */
  serifFont: string
  /** css font-family stacks */
  bodyStack: string
  serifStack: string
}

/** Serif paired with each body font for the editorial headline treatment. */
const SERIF_PAIRING: Record<string, string> = {
  'Inter': 'Cormorant Garamond',
  'Poppins': 'Playfair Display',
  'Raleway': 'Playfair Display',
  'Montserrat': 'Playfair Display',
  'Lato': 'Playfair Display',
  'Roboto': 'Playfair Display',
  'Playfair Display': 'Playfair Display',
  'Cormorant Garamond': 'Cormorant Garamond',
}

const SERIF_STACK: Record<string, string> = {
  'Cormorant Garamond': "'Cormorant Garamond', 'Times New Roman', serif",
  'Playfair Display': "'Playfair Display', 'Times New Roman', serif",
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '')
  return m ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) } : null
}

export function withAlpha(hex: string, alpha: number): string {
  const c = hexToRgb(hex)
  return c ? `rgba(${c.r},${c.g},${c.b},${alpha})` : hex
}

export const DEFAULT_ACCENT = '#9A7B4F'

export function getSiteTheme(website?: Website | null): SiteTheme {
  const template = website?.template || 'atelier'
  const dark = template === 'noir' || template === 'pulse'
  const rawAccent = website?.primary_color || DEFAULT_ACCENT
  // In the dark variant a very dark accent would disappear — lift it gently.
  const accent = dark && hexToRgb(rawAccent) && (hexToRgb(rawAccent)!.r + hexToRgb(rawAccent)!.g + hexToRgb(rawAccent)!.b) / 3 < 90
    ? '#C2A878'
    : rawAccent
  const bodyFont = website?.font || 'Inter'
  const serifFont = SERIF_PAIRING[bodyFont] || 'Playfair Display'

  return dark
    ? {
        variant: 'noir',
        dark: true,
        bg: '#121110',
        surface: '#1A1917',
        raised: '#161514',
        text: '#F2EFE9',
        muted: '#A8A29A',
        faint: '#6E6A63',
        hairline: '#2A2825',
        accent,
        accentSoft: withAlpha(accent, 0.14),
        bodyFont,
        serifFont,
        bodyStack: `'${bodyFont}', system-ui, sans-serif`,
        serifStack: SERIF_STACK[serifFont] || "'Playfair Display', serif",
      }
    : {
        variant: 'atelier',
        dark: false,
        bg: '#FAFAF8',
        surface: '#FFFFFF',
        raised: '#F4F2EE',
        text: '#1C1B19',
        muted: '#6B675F',
        faint: '#9B958A',
        hairline: '#E7E4DD',
        accent,
        accentSoft: withAlpha(accent, 0.1),
        bodyFont,
        serifFont,
        bodyStack: `'${bodyFont}', system-ui, sans-serif`,
        serifStack: SERIF_STACK[serifFont] || "'Cormorant Garamond', serif",
      }
}

/**
 * Google Fonts family names must be URL-encoded with `+` for spaces — the
 * css2 API rejects `%20` with a 400, which silently killed every multi-word
 * family ("Playfair Display", "Cormorant Garamond") and left the page on the
 * system fallback.
 */
function fontFamilyParam(name: string): string {
  return encodeURIComponent(name.trim()).replace(/%20/g, '+')
}

/** Injects the Google Fonts stylesheet for the body + paired serif faces. */
export function useSiteFonts(theme: SiteTheme) {
  useEffect(() => {
    const families = new Set<string>()
    const body = theme.bodyFont
    const serif = theme.serifFont
    families.add(
      body === 'Cormorant Garamond' || body === 'Playfair Display'
        ? `family=${fontFamilyParam(body)}:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500`
        : `family=${fontFamilyParam(body)}:wght@300;400;500;600`,
    )
    if (serif !== body) {
      families.add(`family=${fontFamilyParam(serif)}:ital,wght@0,400;0,500;0,600;1,400;1,500`)
    }
    const href = `https://fonts.googleapis.com/css2?${[...families].join('&')}&display=swap`
    // Ids must be valid CSS/DOM ids — family names contain spaces.
    const id = `site-fonts-${body}-${serif}`.replace(/\s+/g, '-').toLowerCase()

    // Preconnect once so the font files start downloading immediately.
    if (!document.getElementById('site-fonts-preconnect')) {
      const pre1 = document.createElement('link')
      pre1.id = 'site-fonts-preconnect'
      pre1.rel = 'preconnect'
      pre1.href = 'https://fonts.googleapis.com'
      document.head.appendChild(pre1)
      const pre2 = document.createElement('link')
      pre2.rel = 'preconnect'
      pre2.href = 'https://fonts.gstatic.com'
      pre2.crossOrigin = 'anonymous'
      document.head.appendChild(pre2)
    }

    if (!document.getElementById(id)) {
      const link = document.createElement('link')
      link.id = id
      link.rel = 'stylesheet'
      link.href = href
      document.head.appendChild(link)
    }
  }, [theme.bodyFont, theme.serifFont])
}

/* ------------------------------------------------------------------ */
/* Shared content helpers                                              */
/* ------------------------------------------------------------------ */

/** Curated architectural photography, used when no hero image is provided. */
export const FALLBACK_HERO_IMAGE =
  'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=2400&q=80'

export const FALLBACK_ABOUT_IMAGE =
  'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1600&q=80'

export function initials(name: string): string {
  return (name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || '')
    .join('')
}

export function formatPrice(price: number | null, listingType?: string): string {
  if (!price) return 'Price on request'
  const formatted = `$${price.toLocaleString()}`
  return listingType === 'for_rent' ? `${formatted}/mo` : formatted
}

/**
 * Shared keyframes for the public site (slow zooms, quiet fades).
 * Rendered once per page via <SiteStyles />.
 */
export const SITE_KEYFRAMES = `
@keyframes siteFadeUp { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
@keyframes siteFadeIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes siteDot { 0%, 80%, 100% { opacity: .25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
@keyframes siteScrollHint { 0% { opacity: 0; transform: translateY(-4px); } 50% { opacity: 1; } 100% { opacity: 0; transform: translateY(4px); } }
.site-fade-up { animation: siteFadeUp .7s cubic-bezier(.22,.61,.36,1) both; }
.site-fade-in { animation: siteFadeIn .9s ease both; }
`
