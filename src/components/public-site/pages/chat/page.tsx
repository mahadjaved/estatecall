import { createClient as createSsrClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import ChatPageClient from '@/components/public-site/pages/chat/ChatPageClient'

export default async function ChatPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  // Service role first: the embeddable chat must keep answering even when the
  // built-in website builder is disabled (unpublished rows are RLS-invisible
  // to anonymous visitors).
  const supabase = createServiceClient() || (await createSsrClient())

  if (!supabase) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'Inter, system-ui, sans-serif', background: '#f8fafc' }}>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: '14px', color: '#64748b' }}>Chat is not available</p>
        </div>
      </div>
    )
  }

  const { data: business } = await supabase
    .from('businesses')
    .select('id, name, slug')
    .eq('slug', slug)
    .single()

  if (!business) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'Inter, system-ui, sans-serif', background: '#f8fafc' }}>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: '14px', color: '#64748b' }}>Chat is not available</p>
        </div>
      </div>
    )
  }

  const { data: website } = await supabase
    .from('websites')
    .select('business_id, template, primary_color, secondary_color, font, site_title, agent_id, is_published')
    .eq('business_id', business.id)
    .single()

  return <ChatPageClient business={business} website={website} />
}
