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
 * `font` ships in add_dashboard_font_preference.sql and `sidebar_sticky`
 * in add_dashboard_sticky_sidebar.sql. Deployments apply migrations by
 * hand, so an instance that has not run them yet would 500 on an unknown
 * column — select them separately and fall back when missing.
 */
const SELECT_WITH_STICKY = 'theme, accent, font, sidebar_collapsed, sidebar_sticky'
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

  let { data, error } = await read(SELECT_WITH_STICKY)
  if (error) {
    const second = await read(SELECT_WITH_FONT)
    data = second.data
    error = second.error
    if (error) {
      const third = await read(SELECT_WITHOUT_FONT)
      data = third.data
      error = third.error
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
  if (typeof body.sidebar_sticky === 'boolean') update.sidebar_sticky = body.sidebar_sticky
  if (Object.keys(update).length === 2) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const write = (payload: Record<string, unknown>, columns: string) =>
    supabase
      .from('user_dashboard_preferences')
      .upsert(payload, { onConflict: 'user_id' })
      .select(columns)
      .single()

  // Try the fullest select first (with sticky + font), then degrade.
  let { data, error } = await write(update, SELECT_WITH_STICKY)

  if (error) {
    // If sticky column is missing, drop it and retry with font select.
    const { sidebar_sticky: _sticky, ...withoutSticky } = update
    const hasStickyOnly = update.sidebar_sticky !== undefined && Object.keys(withoutSticky).length <= 2
    // If the only requested change was sticky and we can't save it, report as
    // not yet available but don't hard-fail other prefs.
    if (hasStickyOnly && Object.keys(update).length === 3 && update.sidebar_sticky !== undefined) {
      // Try without sticky column entirely — if that also fails, return 503 for sticky-only.
      // If there are other fields, continue below.
    }

    // First fallback: try without sticky (still with font)
    let retryPayload: Record<string, unknown> = withoutSticky
    let retryColumns = SELECT_WITH_FONT
    let result = await write(retryPayload, retryColumns)

    if (result.error) {
      // Second fallback: without font (and without sticky already)
      const { font: _font, ...withoutFont } = retryPayload
      const fontOnly = Object.keys(withoutFont).length <= 2
      if (fontOnly) {
        // If after removing font+sticky nothing left meaningful, check if original was sticky-only
        if (hasStickyOnly) {
          return NextResponse.json({ error: 'Sticky preference is not available yet' }, { status: 503 })
        }
        return NextResponse.json({ error: 'Font preference is not available yet' }, { status: 503 })
      }
      const withoutFontResult = await write(withoutFont, SELECT_WITHOUT_FONT)
      data = withoutFontResult.data
      error = withoutFontResult.error
    } else {
      data = result.data
      error = result.error
      // If original also included sticky and we succeeded without it, it's ok —
      // server doesn't have column yet, client still has localStorage.
      if (update.sidebar_sticky !== undefined && !hasStickyOnly) {
        error = null
      } else if (hasStickyOnly) {
        // sticky-only request on instance without column — keep 503 semantics
        // but don't error if we want graceful degradation. For now, treat as ok
        // with local storage fallback.
        error = null
        data = data as any
      }
    }
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ preferences: { ...DEFAULT_PREFERENCES, ...asRow(data) } })
}
