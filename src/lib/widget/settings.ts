/**
 * Chat widget appearance settings — single source of truth for the shape,
 * the defaults, and the parsing.
 *
 * Kept separate from the website builder's styling on purpose: the widget is
 * embedded on the realtor's own site, so its theme and accent are independent
 * of both the builder template and the dashboard's own appearance settings.
 */

export type WidgetTheme = 'light' | 'dark'
export type WidgetCorners = 'rounded' | 'sharp'
export type WidgetPlacement = 'bottom-right' | 'bottom-left'

export interface WidgetSettings {
  /** Falls back to the business name when empty. */
  display_name: string | null
  welcome_message: string
  theme: WidgetTheme
  accent_color: string
  /** Paints the header bar in the accent colour instead of the surface. */
  tinted_header: boolean
  corner_style: WidgetCorners
  placement: WidgetPlacement
}

export const DEFAULT_WIDGET_SETTINGS: WidgetSettings = {
  display_name: null,
  welcome_message: 'Hi! How can I help you today?',
  theme: 'light',
  accent_color: '#0d7377',
  tinted_header: false,
  corner_style: 'rounded',
  placement: 'bottom-right',
}

export const WIDGET_THEMES: { value: WidgetTheme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

export const WIDGET_CORNERS: { value: WidgetCorners; label: string }[] = [
  { value: 'rounded', label: 'Rounded corners' },
  { value: 'sharp', label: 'Sharp edges' },
]

export const WIDGET_PLACEMENTS: { value: WidgetPlacement; label: string }[] = [
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'bottom-left', label: 'Bottom left' },
]

/** `#abc` / `abc123` / `#ABC123` → `#abc123`, or null when unparseable. */
export function normalizeHex(input: string | null | undefined): string | null {
  if (!input) return null
  let value = String(input).trim()
  if (!value.startsWith('#')) value = `#${value}`
  if (/^#[0-9a-fA-F]{3}$/.test(value)) {
    value = `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`
  }
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

/**
 * Coerce an arbitrary row (or null) into a complete settings object. Unknown
 * or missing values fall back to the default rather than rendering a broken
 * widget on a visitor's site.
 */
export function parseWidgetSettings(row: unknown): WidgetSettings {
  const source = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>
  const name = typeof source.display_name === 'string' ? source.display_name.trim() : ''
  const welcome =
    typeof source.welcome_message === 'string' && source.welcome_message.trim()
      ? source.welcome_message.trim()
      : DEFAULT_WIDGET_SETTINGS.welcome_message

  return {
    display_name: name || null,
    welcome_message: welcome,
    theme: pick<WidgetTheme>(source.theme, ['light', 'dark'], DEFAULT_WIDGET_SETTINGS.theme),
    accent_color:
      normalizeHex(source.accent_color as string) ?? DEFAULT_WIDGET_SETTINGS.accent_color,
    tinted_header: source.tinted_header === true,
    corner_style: pick<WidgetCorners>(
      source.corner_style,
      ['rounded', 'sharp'],
      DEFAULT_WIDGET_SETTINGS.corner_style
    ),
    placement: pick<WidgetPlacement>(
      source.placement,
      ['bottom-right', 'bottom-left'],
      DEFAULT_WIDGET_SETTINGS.placement
    ),
  }
}

/**
 * Readable foreground for a background colour (WCAG relative luminance).
 *
 * The admin can pick any accent, including a pale one — white-on-yellow would
 * be unreadable, so the tinted header and the launcher derive their text
 * colour instead of assuming white.
 */
export function foregroundFor(hex: string): string {
  const clean = normalizeHex(hex) ?? '#000000'
  const channels = [1, 3, 5].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  )
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luminance > 0.45 ? '#111111' : '#ffffff'
}
