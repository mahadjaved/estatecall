import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { normalizeHex } from '@/lib/themes'

export const dynamic = 'force-dynamic'

async function userId() {
  const client = await createClient()
  if (!client) return null
  const { data } = await client.auth.getUser()
  return data.user?.id || null
}

export async function GET() {
  const id = await userId()
  if (!id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data } = await supabase
    .from('user_dashboard_preferences')
    .select('theme, accent, sidebar_collapsed')
    .eq('user_id', id)
    .maybeSingle()
  return NextResponse.json({ preferences: data || { theme: 'light', accent: 'teal', sidebar_collapsed: false } })
}

export async function PATCH(request: Request) {
  const id = await userId()
  if (!id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { theme?: unknown; accent?: unknown; sidebar_collapsed?: unknown } | null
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
  if (typeof body.sidebar_collapsed === 'boolean') update.sidebar_collapsed = body.sidebar_collapsed
  if (Object.keys(update).length === 2) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data, error } = await supabase
    .from('user_dashboard_preferences')
    .upsert(update, { onConflict: 'user_id' })
    .select('theme, accent, sidebar_collapsed')
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ preferences: data })
}
