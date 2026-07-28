/**
 * Accent color theme catalog — single source of truth for the Settings →
 * Appearance picker and the no-flash boot script.
 *
 * Mirrors wacrm's `src/lib/themes.ts` shape (id/name/tagline/swatch,
 * `data-*` attribute driven, localStorage-persisted, applied before first
 * paint). Independent of light/dark mode, which is handled separately by
 * `next-themes` (see `src/components/theme-provider.tsx`) via the existing
 * `.dark` class — this only ever toggles `data-accent` on `<html>` and
 * touches `--primary` / `--primary-foreground` / `--ring` in
 * `src/styles/globals.css`.
 *
 * Adding a new accent is a two-step change, same as wacrm:
 *   1. Add the `html[data-accent="<id>"]` / `.dark[data-accent="<id>"]`
 *      block in globals.css with every token from an existing accent.
 *   2. Add an entry below. The order here drives the picker grid.
 */

export const ACCENT_IDS = ['teal', 'violet', 'emerald', 'amber', 'rose'] as const

export type AccentId = (typeof ACCENT_IDS)[number]

export const DEFAULT_ACCENT: AccentId = 'teal'

export const ACCENT_STORAGE_KEY = 'estatecall.accent'

export interface AccentMeta {
  id: AccentId
  name: string
  tagline: string
  /** Static swatch color for the picker chip — mirrors `--primary` of the
   *  same accent's light variant in globals.css so the picker doesn't need
   *  a getComputedStyle round-trip before the page settles. */
  swatch: string
}

export const ACCENTS: ReadonlyArray<AccentMeta> = [
  {
    id: 'teal',
    name: 'Teal',
    tagline: "The app's default — calm, professional.",
    swatch: 'hsl(183 80% 26%)',
  },
  {
    id: 'violet',
    name: 'Violet',
    tagline: 'Confident, slightly playful.',
    swatch: 'hsl(262 83% 58%)',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    tagline: 'Growth-coded, a warmer green than the default teal.',
    swatch: 'hsl(160 84% 30%)',
  },
  {
    id: 'amber',
    name: 'Amber',
    tagline: 'Warm and energetic.',
    swatch: 'hsl(38 92% 42%)',
  },
  {
    id: 'rose',
    name: 'Rose',
    tagline: 'Bold and distinctive.',
    swatch: 'hsl(347 77% 50%)',
  },
]

export function isAccentId(value: unknown): value is AccentId {
  return typeof value === 'string' && (ACCENT_IDS as readonly string[]).includes(value)
}
