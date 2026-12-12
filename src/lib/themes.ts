/**
 * Accent color theme — single source of truth for Settings → Appearance.
 *
 * Supports:
 *   - named presets, including Teal as the default
 *   - previously saved custom colors and monochrome
 *
 * Light/dark adaptation is handled at apply-time by deriving HSL triples
 * with different luminance so contrast stays readable in both modes.
 */

export const ACCENT_STORAGE_KEY = 'estatecall.accent'
export const DEFAULT_ACCENT_HEX = '#0d7377'
export const DEFAULT_ACCENT_ID = 'teal'

/** Built-in presets shown in Appearance. */
export interface AccentPreset {
  id: string
  name: string
  tagline: string
  hex: string
}

export const ACCENT_PRESETS: ReadonlyArray<AccentPreset> = [
  {
    id: 'teal',
    name: 'Teal',
    tagline: 'Default accent',
    hex: DEFAULT_ACCENT_HEX,
  },
  { id: 'green', name: 'Green', tagline: '#15bd0f', hex: '#15bd0f' },
  { id: 'blue', name: 'Blue', tagline: '#0f69bd', hex: '#0f69bd' },
  { id: 'purple', name: 'Purple', tagline: '#771cbd', hex: '#771cbd' },
  { id: 'yellow', name: 'Yellow', tagline: '#d1c000', hex: '#d1c000' },
  { id: 'red', name: 'Red', tagline: '#d10000', hex: '#d10000' },
]

export type AccentValue =
  | { kind: 'preset'; id: string; hex: string }
  | { kind: 'custom'; hex: string }
  | { kind: 'monochrome' }

/** Parse a stored accent string into a structured value. */
export function parseAccent(raw: string | null | undefined): AccentValue {
  if (raw === 'monochrome') return { kind: 'monochrome' }

  const named = ACCENT_PRESETS.find(({ id }) => id === raw)
  if (named) return { kind: 'preset', id: named.id, hex: named.hex }

  const legacy: Record<string, string> = {
    violet: '#7c3aed',
    emerald: '#059669',
    amber: '#d97706',
    rose: '#e11d48',
  }
  const hex = raw ? normalizeHex(raw.startsWith('custom:') ? raw.slice(7) : legacy[raw] ?? raw) : null
  if (hex) {
    const matching = ACCENT_PRESETS.find((preset) => preset.hex === hex)
    return matching ? { kind: 'preset', id: matching.id, hex } : { kind: 'custom', hex }
  }

  return { kind: 'preset', id: DEFAULT_ACCENT_ID, hex: DEFAULT_ACCENT_HEX }
}

export function serializeAccent(value: AccentValue): string {
  if (value.kind === 'monochrome') return 'monochrome'
  if (value.kind === 'preset') return value.id
  return `custom:${value.hex.toLowerCase()}`
}

export function normalizeHex(input: string | null | undefined): string | null {
  if (!input) return null
  let s = input.trim()
  if (!s.startsWith('#')) s = `#${s}`
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    const r = s[1]
    const g = s[2]
    const b = s[3]
    s = `#${r}${r}${g}${g}${b}${b}`
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) return null
  return s.toLowerCase()
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = normalizeHex(hex) || DEFAULT_ACCENT_HEX
  return {
    r: parseInt(h.slice(1, 3), 16),
    g: parseInt(h.slice(3, 5), 16),
    b: parseInt(h.slice(5, 7), 16),
  }
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
        break
      case gn:
        h = ((bn - rn) / d + 2) / 6
        break
      default:
        h = ((rn - gn) / d + 4) / 6
        break
    }
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) }
}

export function hexToHslParts(hex: string): { h: number; s: number; l: number } {
  const { r, g, b } = hexToRgb(hex)
  return rgbToHsl(r, g, b)
}

/**
 * Relative luminance (WCAG). Used to pick a readable foreground on the
 * accent swatch and to decide whether to brighten or darken for dark mode.
 */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const lin = [r, g, b].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}

export function foregroundForHex(hex: string): string {
  // Choose the foreground with the higher WCAG contrast ratio. A fixed
  // luminance threshold is unreliable for saturated colours, especially when
  // a theme-adjusted shade no longer has the luminance of the picked hex.
  const luminance = relativeLuminance(hex)
  const darkContrast = (luminance + 0.05) / (relativeLuminance('#1a1a1a') + 0.05)
  const whiteContrast = 1.05 / (luminance + 0.05)
  return darkContrast >= whiteContrast ? '0 0% 10%' : '0 0% 100%'
}

/**
 * Neutral and near-extreme colours do not have a meaningful accent hue. In
 * particular, HSL represents black and white with hue 0; adding saturation to
 * them turns them brown/red. Treat these selections as monochrome instead.
 */
export function shouldUseMonochromeForHex(hex: string): boolean {
  const { s, l } = hexToHslParts(hex)
  return s <= 8 || l <= 10 || l >= 90
}

/**
 * Produce light-mode and dark-mode primary HSL triples from a single hex.
 * Light mode makes the picked colour a little deeper and more vivid. Dark
 * mode makes it lighter and slightly less saturated so it remains distinct on
 * near-black surfaces without looking neon.
 */
export function deriveAccentTokens(hex: string): {
  light: { primary: string; foreground: string; ring: string }
  dark: { primary: string; foreground: string; ring: string }
  swatch: string
} {
  const { h, s, l } = hexToHslParts(hex)
  if (shouldUseMonochromeForHex(hex)) {
    return {
      light: { primary: '0 0% 9%', foreground: '0 0% 98%', ring: '0 0% 9%' },
      dark: { primary: '0 0% 96%', foreground: '0 0% 9%', ring: '0 0% 96%' },
      swatch: hex,
    }
  }

  const lightS = Math.min(94, Math.max(48, s + 8))
  let lightL = Math.min(44, Math.max(26, l - 8))
  const darkS = Math.min(82, Math.max(36, s - 10))
  let darkL = Math.min(68, Math.max(52, l + 14))

  // Leave headroom for translucent hover backgrounds and accent-tinted cards.
  while (contrastRatio(hslToApproxHex(h, lightS, lightL), '#f2f3f4') < 6) lightL--
  while (contrastRatio(hslToApproxHex(h, darkS, darkL), '#242424') < 6) darkL++

  const lightPrimary = `${h} ${lightS}% ${lightL}%`
  const darkPrimary = `${h} ${darkS}% ${darkL}%`
  // Evaluate foregrounds against the adjusted tokens, not the original
  // picker value. This preserves readable button labels in both themes.
  const lightFg = foregroundForHex(hslToApproxHex(h, lightS, lightL))
  const darkApprox = hslToApproxHex(h, darkS, darkL)
  const darkFg = foregroundForHex(darkApprox)

  return {
    light: { primary: lightPrimary, foreground: lightFg, ring: lightPrimary },
    dark: { primary: darkPrimary, foreground: darkFg, ring: darkPrimary },
    swatch: hex,
  }
}

function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a)
  const second = relativeLuminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

function hslToApproxHex(h: number, s: number, l: number): string {
  const saturation = s / 100
  const lightness = l / 100
  const amplitude = saturation * Math.min(lightness, 1 - lightness)

  function channel(offset: number) {
    const hue = (offset + h / 30) % 12
    const value = lightness - amplitude * Math.max(Math.min(hue - 3, 9 - hue, 1), -1)
    return Math.round(255 * value).toString(16).padStart(2, '0')
  }

  return '#' + channel(0) + channel(8) + channel(4)
}

/** Apply accent CSS variables on <html>. Safe to call on the server (no-op).
 * Respects monochrome — when monochrome class is present, accent changes are ignored to keep grayscale.
 */
export function applyAccentToDocument(value: AccentValue) {
  if (typeof document === 'undefined') return
  const root = document.documentElement

  // Monochrome is an accent choice (not a theme mode). Force grayscale by
  // adding the `monochrome` class — globals.css overrides --primary to
  // black/white/gray for both light and dark bases — and clear any inline or
  // colored accent so the class-based grayscale always wins.
  const usesAutomaticMonochrome = value.kind !== 'monochrome' && shouldUseMonochromeForHex(value.hex)
  if (value.kind === 'monochrome' || usesAutomaticMonochrome) {
    root.classList.add('monochrome')
    root.style.removeProperty('--primary')
    root.style.removeProperty('--primary-foreground')
    root.style.removeProperty('--ring')
    root.style.removeProperty('--estatecall-dark-primary')
    root.style.removeProperty('--estatecall-dark-primary-foreground')
    root.setAttribute('data-accent', 'monochrome')
    root.setAttribute('data-accent-hex', value.kind === 'monochrome' ? '' : value.hex)
    return
  }

  // Colored accent (preset or custom): drop grayscale and apply the hue.
  root.classList.remove('monochrome')
  const tokens = deriveAccentTokens(value.hex)
  root.style.setProperty('--primary', `var(--estatecall-mode-primary, ${tokens.light.primary})`)
  root.style.setProperty('--primary-foreground', `var(--estatecall-mode-primary-foreground, ${tokens.light.foreground})`)
  root.style.setProperty('--ring', 'var(--primary)')
  root.style.setProperty('--estatecall-dark-primary', tokens.dark.primary)
  root.style.setProperty('--estatecall-dark-primary-foreground', tokens.dark.foreground)
  root.setAttribute('data-accent', value.kind === 'preset' ? value.id : 'custom')
  root.setAttribute('data-accent-hex', value.hex)
}

// ---------------------------------------------------------------------------
// Back-compat shims — a few older files still import these names.
// ---------------------------------------------------------------------------

/** @deprecated Use ACCENT_PRESETS */
export const ACCENTS = ACCENT_PRESETS.map((p) => ({
  id: p.id,
  name: p.name,
  tagline: p.tagline,
  swatch: p.hex.startsWith('#')
    ? (() => {
        const { h, s, l } = hexToHslParts(p.hex)
        return `hsl(${h} ${s}% ${l}%)`
      })()
    : p.hex,
}))

/** @deprecated */
export const ACCENT_IDS = ACCENT_PRESETS.map((p) => p.id) as readonly string[]

/** @deprecated */
export type AccentId = string

/** @deprecated */
export const DEFAULT_ACCENT = DEFAULT_ACCENT_ID

/** @deprecated */
export function isAccentId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}
