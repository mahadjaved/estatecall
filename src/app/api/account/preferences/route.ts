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
}

/**
 * `font` ships in add_dashboard_font_preference.sql. Deployments apply
 * migrations by hand, so a instance that has not run it yet would 500 on an
 * unknown column — select it separately and fall back when it is missing.
 */
const SELECT_WITH_FONT = 'theme, accent, font, sidebar_collapsed'
const SELECT_WITHOUT_FONT = 'theme, accent, sidebar_collapsed'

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

  let { data, error } = await read(SELECT_WITH_FONT)
  if (error) ({ data } = await read(SELECT_WITHOUT_FONT))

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
  } | null
  if (!body) return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  const update: Record<string, unknown> = { user_id: id, updated_at: new Date().toISOString() }
  if (body.theme !== undefined) {
    if (!['light', 'dark', 'system'].includes(String(body.theme))) return NextResponse.json({ error: 'Invalid theme' }, { status: 400 })
    update.theme = body.theme
  }
  if (body.accent !== undefined) {
    const raw = String(body.accent)
    const valid = raw === 'teal' ||
      raw === 'monochrome' ||
      (raw.startsWith('custom:') && Boolean(normalizeHex(raw.slice('custom:'.length)))) ||
      Boolean(normalizeHex(raw))
    if (!valid) return NextResponse.json({ error: 'Invalid accent' }, { status: 400 })
    update.accent = raw
  }
  if (body.font !== undefined) {
    if (!isFontId(body.font)) return NextResponse.json({ error: 'Invalid font' }, { status: 400 })
    update.font = body.font
  }
  if (typeof body.sidebar_collapsed === 'boolean') update.sidebar_collapsed = body.sidebar_collapsed
  if (Object.keys(update).length === 2) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const write = (payload: Record<string, unknown>, columns: string) =>
    supabase
      .from('user_dashboard_preferences')
      .upsert(payload, { onConflict: 'user_id' })
      .select(columns)
      .single()

  let { data, error } = await write(update, SELECT_WITH_FONT)

  // Same pre-migration tolerance as GET: drop `font` and retry so the rest of
  // the preferences still save on an instance without the column.
  //
  // This must retry on *any* failure, not just when the caller sent a font.
  // The first attempt names `font` in its `.select()`, so on an instance
  // without the column even a theme-only PATCH fails — gating the retry on
  // `update.font !== undefined` meant those writes 500'd and the theme was
  // silently never persisted.
  if (error) {
    const { font: _font, ...withoutFont } = update
    const fontOnly = Object.keys(withoutFont).length <= 2
    if (fontOnly) {
      return NextResponse.json({ error: 'Font preference is not available yet' }, { status: 503 })
    }
    ;({ data, error } = await write(withoutFont, SELECT_WITHOUT_FONT))
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ preferences: { ...DEFAULT_PREFERENCES, ...asRow(data) } })
}
