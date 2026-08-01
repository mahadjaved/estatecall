import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { normalizeHex } from '@/lib/themes'
import { isFontId, DEFAULT_FONT_ID } from '@/lib/fonts'

export const dynamic = 'force-dynamic'

async function userId() {
  const client = await createClient()
  if (!client) return null
  const { data } = await client.auth.getUser()
  return data.user?.id || null
}

const DEFAULT_PREFERENCES = {
  theme: 'light',
  accent: 'teal',
  font: DEFAULT_FONT_ID,
  sidebar_collapsed: false,
  sidebar_sticky: false,
}

/**
 * Columns are added behind migrations that deployments apply by hand, so an
 * instance that has not run one yet would 500 on an unknown column. Try the
 * most complete projection first and fall back through progressively leaner
 * sets until one succeeds.
 *
 *  - `font`           ships in add_dashboard_font_preference.sql
 *  - `sidebar_sticky` ships in add_dashboard_sticky_sidebar_preference.sql
 */
const COLUMN_SETS = [
  'theme, accent, font, sidebar_collapsed, sidebar_sticky',
  'theme, accent, font, sidebar_collapsed',
  'theme, accent, sidebar_collapsed, sidebar_sticky',
  'theme, accent, sidebar_collapsed',
]

/** A dynamic `select(columns)` erases the row type, so narrow it back here. */
type PreferencesRow = Partial<Record<string, unknown>>

function asRow(data: unknown): PreferencesRow {
  return data && typeof data === 'object' ? (data as PreferencesRow) : {}
}

export async function GET() {
  const id = await userId()
  if (!id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const read = (columns: string) =>
    supabase
      .from('user_dashboard_preferences')
      .select(columns)
      .eq('user_id', id)
      .maybeSingle()

  let data: unknown = null
  for (const columns of COLUMN_SETS) {
    const { data: d, error } = await read(columns)
    if (!error && d) {
      data = d
      break
    }
  }

  return NextResponse.json({ preferences: { ...DEFAULT_PREFERENCES, ...asRow(data) } })
}

export async function PATCH(request: Request) {
  const id = await userId()
  if (!id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = (await request.json().catch(() => null)) as {
    theme?: unknown
    accent?: unknown
    font?: unknown
    sidebar_collapsed?: unknown
    sidebar_sticky?: unknown
  } | null
  if (!body) return NextResponse.json({ error: 'Invalid body' }, { status: 400 })

  const provided: Record<string, unknown> = {}
  if (body.theme !== undefined) {
    if (!['light', 'dark', 'system'].includes(String(body.theme))) return NextResponse.json({ error: 'Invalid theme' }, { status: 400 })
    provided.theme = body.theme
  }
  if (body.accent !== undefined) {
    const raw = String(body.accent)
    const valid = raw === 'teal' ||
      raw === 'monochrome' ||
      (raw.startsWith('custom:') && Boolean(normalizeHex(raw.slice('custom:'.length)))) ||
      Boolean(normalizeHex(raw))
    if (!valid) return NextResponse.json({ error: 'Invalid accent' }, { status: 400 })
    provided.accent = raw
  }
  if (body.font !== undefined) {
    if (!isFontId(body.font)) return NextResponse.json({ error: 'Invalid font' }, { status: 400 })
    provided.font = body.font
  }
  if (typeof body.sidebar_collapsed === 'boolean') provided.sidebar_collapsed = body.sidebar_collapsed
  if (typeof body.sidebar_sticky === 'boolean') provided.sidebar_sticky = body.sidebar_sticky

  if (Object.keys(provided).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const write = (payload: Record<string, unknown>, columns: string) =>
    supabase
      .from('user_dashboard_preferences')
      .upsert(payload, { onConflict: 'user_id' })
      .select(columns)
      .single()

  let lastError: string | null = null
  for (const columns of COLUMN_SETS) {
    const available = columns.split(',').map((c) => c.trim())
    // Only write fields the current projection can store — this both avoids
    // referencing an un-migrated column and lets us descend to a leaner set.
    const payload: Record<string, unknown> = { user_id: id, updated_at: new Date().toISOString() }
    let hasField = false
    for (const key of Object.keys(provided)) {
      if (available.includes(key)) {
        payload[key] = provided[key]
        hasField = true
      }
    }
    if (!hasField) continue

    const { data, error } = await write(payload, columns)
    if (!error) {
      return NextResponse.json({ preferences: { ...DEFAULT_PREFERENCES, ...asRow(data) } })
    }
    lastError = error.message
  }

  // No projection could accept the requested fields — usually because the
  // instance has not run the migration for the only field the caller sent.
  const keys = Object.keys(provided)
  if (keys.length === 1 && keys[0] === 'font') {
    return NextResponse.json({ error: 'Font preference is not available yet' }, { status: 503 })
  }
  if (keys.length === 1 && keys[0] === 'sidebar_sticky') {
    return NextResponse.json({ error: 'Sticky sidebar preference is not available yet' }, { status: 503 })
  }
  return NextResponse.json({ error: lastError || 'Unable to save preferences' }, { status: 500 })
}
