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
  compact_mode: false,
  dock_mode: false,
}

/**
 * `font`, `sidebar_sticky`, `compact_mode`, and `dock_mode` ship in separate
 * migrations. Deployments apply migrations by hand, so an instance that has
 * not run a newer one yet would fail on an unknown column — degrade optional
 * columns progressively until the select/upsert succeeds.
 */
const BASE_COLUMNS = ['theme', 'accent', 'sidebar_collapsed'] as const
const OPTIONAL_COLUMNS = ['font', 'sidebar_sticky', 'compact_mode', 'dock_mode'] as const
type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number]

/** A dynamic `select(columns)` erases the row type, so narrow it back here. */
type PreferencesRow = Partial<Record<string, unknown>>

function asRow(data: unknown): PreferencesRow {
  return data && typeof data === 'object' ? (data as PreferencesRow) : {}
}

function pickOptionalColumnToDrop(
  activeOptional: OptionalColumn[],
  errorMessage?: string
): OptionalColumn | null {
  if (activeOptional.length === 0) return null
  if (errorMessage) {
    const matched = activeOptional.find((col) => errorMessage.includes(col))
    if (matched) return matched
  }
  return activeOptional[activeOptional.length - 1]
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

  let activeOptional: OptionalColumn[] = [...OPTIONAL_COLUMNS]
  let data: unknown = null

  while (true) {
    const cols = [...BASE_COLUMNS, ...activeOptional].join(', ')
    const result = await read(cols)
    if (!result.error) {
      data = result.data
      break
    }
    const drop = pickOptionalColumnToDrop(activeOptional, result.error.message)
    if (!drop) {
      data = result.data
      break
    }
    activeOptional = activeOptional.filter((col) => col !== drop)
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
    compact_mode?: unknown
    dock_mode?: unknown
  } | null
  if (!body) return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  const update: Record<string, unknown> = { user_id: id, updated_at: new Date().toISOString() }
  if (body.theme !== undefined) {
    if (!['light', 'dark', 'system'].includes(String(body.theme))) {
      return NextResponse.json({ error: 'Invalid theme' }, { status: 400 })
    }
    update.theme = body.theme
  }
  if (body.accent !== undefined) {
    const raw = String(body.accent)
    const valid =
      raw === 'teal' ||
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
  if (typeof body.compact_mode === 'boolean') update.compact_mode = body.compact_mode
  if (typeof body.dock_mode === 'boolean') update.dock_mode = body.dock_mode
  if (Object.keys(update).length === 2) {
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

  let activeOptional: OptionalColumn[] = [...OPTIONAL_COLUMNS]
  const payload: Record<string, unknown> = { ...update }
  let data: unknown = null
  let lastError: { message: string } | null = null

  while (true) {
    const cols = [...BASE_COLUMNS, ...activeOptional].join(', ')
    const result = await write(payload, cols)
    if (!result.error) {
      data = result.data
      lastError = null
      break
    }

    const drop = pickOptionalColumnToDrop(activeOptional, result.error.message)
    if (!drop) {
      lastError = result.error
      break
    }

    activeOptional = activeOptional.filter((col) => col !== drop)
    delete payload[drop]

    if (Object.keys(payload).length <= 2) {
      return NextResponse.json({ error: `${drop} preference is not available yet` }, { status: 503 })
    }
  }

  if (lastError) return NextResponse.json({ error: lastError.message }, { status: 500 })
  return NextResponse.json({ preferences: { ...DEFAULT_PREFERENCES, ...asRow(data) } })
}
