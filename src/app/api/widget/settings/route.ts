import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
/**
 * GET  /api/widget/settings            → settings for the signed-in business
 * GET  /api/widget/settings?slug=…     → public read for the embedded widget
 * PUT  /api/widget/settings            → save (Full Access on `widget`)
 *
 * The public read is intentional: the widget renders for anonymous visitors
 * and needs its own appearance before it can paint. Only presentation lives
 * in this table.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import {
  DEFAULT_WIDGET_SETTINGS,
  normalizeHex,
  parseWidgetSettings,
} from '@/lib/widget/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLUMNS =
  'display_name, welcome_message, theme, accent_color, tinted_header, corner_style, placement'

export async function GET(request: NextRequest) {
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const slug = request.nextUrl.searchParams.get('slug')

  // Public path: the embedded widget bootstrapping itself by business slug.
  if (slug) {
    const context = await resolveDeploymentBusiness(supabase, { slugs: [slug] })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })

    const { data } = await supabase
      .from('widget_settings')
      .select(COLUMNS)
      .eq('business_id', context.business.id)
      .maybeSingle()

    return NextResponse.json({ settings: parseWidgetSettings(data) })
  }

  // Dashboard path.
  const auth = await requirePermission('widget', 'view')
  if (isDenied(auth)) return auth.response

  const { data, error } = await supabase
    .from('widget_settings')
    .select(COLUMNS)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  // A missing table (migration not yet applied) degrades to defaults rather
  // than breaking the widget page.
  if (error) {
    console.error('[widget] settings read failed:', error.message)
    return NextResponse.json({ settings: DEFAULT_WIDGET_SETTINGS, unavailable: true })
  }

  return NextResponse.json({ settings: parseWidgetSettings(data) })
}

export async function PUT(request: NextRequest) {
  const auth = await requirePermission('widget', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  // Re-parse rather than trusting the client: this is the same coercion the
  // reader uses, so an out-of-range value can never reach the column checks.
  const settings = parseWidgetSettings(body)

  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  if (raw.accent_color !== undefined && !normalizeHex(raw.accent_color as string)) {
    return NextResponse.json({ error: 'Invalid accent colour' }, { status: 400 })
  }
  if (settings.welcome_message.length > 300) {
    return NextResponse.json({ error: 'Welcome message is too long' }, { status: 400 })
  }
  if ((settings.display_name || '').length > 60) {
    return NextResponse.json({ error: 'Display name is too long' }, { status: 400 })
  }

  const { error } = await supabase.from('widget_settings').upsert(
    {
      business_id: auth.businessId,
      ...settings,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'business_id' }
  )

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ settings })
}
