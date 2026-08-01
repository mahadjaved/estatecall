/**
 * Interface font — single source of truth for Settings → Appearance.
 *
 * Three choices: Inter (the app default), Geist, and the viewer's own system
 * font. The selection is applied as a `data-font` attribute on <html>, which
 * globals.css maps to the `--font-sans` variable that Tailwind's `font-sans`
 * utility reads. That keeps the switch to a single attribute write — no
 * per-component class changes, and it can be set before first paint by the
 * boot script.
 *
 * Stored per user, alongside theme and accent.
 */

export const FONT_STORAGE_KEY = 'estatecall.font'
export const FONT_PREFERENCE_EVENT = 'estatecall:font-preference'

export type FontId = 'inter' | 'geist' | 'system'

export const DEFAULT_FONT_ID: FontId = 'inter'

export interface FontOption {
  id: FontId
  name: string
  description: string
  /** Rendered in the picker so each option previews itself. */
  stack: string
}

const SYSTEM_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'

export const FONT_OPTIONS: readonly FontOption[] = [
  {
    id: 'inter',
    name: 'Inter',
    description: "The app's default — neutral and highly legible.",
    stack: `Inter, system-ui, sans-serif`,
  },
  {
    id: 'geist',
    name: 'Geist',
    description: 'Geometric and modern, with a slightly wider set.',
    stack: `Geist, system-ui, sans-serif`,
  },
  {
    id: 'system',
    name: 'System font',
    description: 'Matches your operating system. Nothing to download.',
    stack: SYSTEM_STACK,
  },
] as const

export function isFontId(value: unknown): value is FontId {
  return value === 'inter' || value === 'geist' || value === 'system'
}

/** Parse a stored value, falling back to the default for anything unknown. */
export function parseFont(raw: string | null | undefined): FontId {
  return isFontId(raw) ? raw : DEFAULT_FONT_ID
}

export function fontOption(id: FontId): FontOption {
  return FONT_OPTIONS.find((option) => option.id === id) ?? FONT_OPTIONS[0]
}

/**
 * Apply the font to <html>. Safe to call on the server (no-op).
 *
 * Inter is the default and is expressed as the absence of the attribute, so
 * the base `:root` rule in globals.css applies.
 */
export function applyFontToDocument(id: FontId) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (id === DEFAULT_FONT_ID) root.removeAttribute('data-font')
  else root.setAttribute('data-font', id)
}
