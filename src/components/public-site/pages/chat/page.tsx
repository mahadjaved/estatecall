import { createClient as createSsrClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import ChatPageClient from '@/components/public-site/pages/chat/ChatPageClient'
import { parseWidgetSettings } from '@/lib/widget/settings'

export const dynamic = 'force-dynamic'

export default async function ChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const floating = query.mode === 'floating'

  // The public widget must resolve its tenant from the URL. Service role is
  // deliberate: unpublished built-in sites are invisible to anonymous RLS,
  // but their owners can still use the widget on an external website.
  const supabase = createServiceClient() || (await createSsrClient())
  if (!supabase) return <Unavailable />

  const { data: business } = await supabase
    .from('businesses')
    .select('id, name, slug')
    .eq('slug', slug)
    .maybeSingle()
  if (!business) return <Unavailable />

  const { data: website } = await supabase
    .from('websites')
    .select('business_id, template, primary_color, secondary_color, font, site_title, agent_id, is_published')
    .eq('business_id', business.id)
    .eq('is_primary', true)
    .maybeSingle()
  if (!website) return <Unavailable />

  const { data: widgetRow } = await supabase
    .from('widget_settings')
    .select('display_name, welcome_message, theme, accent_color, tinted_header, corner_style, placement')
    .eq('business_id', business.id)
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

function Unavailable() {
  return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">Chat is not available</div>
}
