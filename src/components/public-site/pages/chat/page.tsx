import { createClient } from '@/lib/supabase/server'
import ChatPageClient from '@/components/public-site/pages/chat/ChatPageClient'

export default async function ChatPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const supabase = await createClient()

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
    .select('*')
    .eq('business_id', business.id)
    .single()

  return <ChatPageClient business={business} website={website} />
}
