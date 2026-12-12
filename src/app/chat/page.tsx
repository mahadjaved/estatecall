import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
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

  // The agency's widget remains available when the built-in website is unpublished.
  const supabase = createServiceClient()
  if (!supabase) return <Unavailable />
  const context = await resolveDeploymentBusiness(supabase, { slugs: [params.slug] })
  if (!context.business) return <Unavailable />
  const { business } = context
  // Only the styling fields the concierge UI consumes — nothing more.
  const { data: website } = await supabase
    .from('websites')
    .select('business_id, template, primary_color, secondary_color, font, site_title, agent_id, is_published')
    .eq('business_id', business.id)
    .eq('is_primary', true)
    .maybeSingle()
  if (!website) return <Unavailable />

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
