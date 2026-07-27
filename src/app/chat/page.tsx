import { createClient } from '@/lib/supabase/server'
import ChatPageClient from '@/components/public-site/pages/chat/ChatPageClient'

export const dynamic = 'force-dynamic'

export default async function ChatPage() {
  const supabase = await createClient()
  if (!supabase) return <Unavailable />
  const { data: website } = await supabase.from('websites').select('*').eq('is_primary', true).maybeSingle()
  if (!website) return <Unavailable />
  const { data: business } = await supabase.from('businesses').select('id, name, slug').eq('id', website.business_id).maybeSingle()
  if (!business) return <Unavailable />
  return <ChatPageClient business={business} website={website} />
}
function Unavailable() { return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">Chat is not available</div> }
