import { createClient as createSsrClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import ChatPageClient from '@/components/public-site/pages/chat/ChatPageClient'
import { parseWidgetSettings } from '@/lib/widget/settings'

export const dynamic = 'force-dynamic'

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  // ?mode=floating renders the corner launcher instead of filling the
  // viewport, so the admin "Open Widget" preview shows what a visitor
  // actually sees on a site rather than a fullscreen page.
  const params = await searchParams
  const floating = params?.mode === 'floating'

  // The embeddable concierge must keep working when the built-in website
  // builder is disabled — realtors with their own website still embed this
  // page. Anonymous visitors cannot read an unpublished `websites` row
  // through RLS ("Public can view published websites" requires
  // is_published = true), so resolve the site with the service role and fall
  // back to the request-scoped client when no service key is configured.
  const supabase = createServiceClient() || (await createSsrClient())
  if (!supabase) return <Unavailable />
  // Only the styling fields the concierge UI consumes — nothing more.
  const { data: website } = await supabase
    .from('websites')
    .select('business_id, template, primary_color, secondary_color, font, site_title, agent_id, is_published')
    .eq('is_primary', true)
    .maybeSingle()
  if (!website) return <Unavailable />
  const { data: business } = await supabase.from('businesses').select('id, name, slug').eq('id', website.business_id).maybeSingle()
  if (!business) return <Unavailable />

  // Appearance is read server-side so the widget paints correctly on first
  // frame instead of flashing the defaults. A missing table (migration not
  // applied yet) parses to the defaults rather than failing the page.
  const { data: widgetRow } = await supabase
    .from('widget_settings')
    .select('display_name, welcome_message, theme, accent_color, tinted_header, corner_style, placement')
    .eq('business_id', website.business_id)
    .maybeSingle()

  return (
    <ChatPageClient
      business={business}
      website={website}
      floating={floating}
      widgetSettings={parseWidgetSettings(widgetRow)}
    />
  )
}
function Unavailable() { return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">Chat is not available</div> }
