import { createClient } from '@/lib/supabase/server'
import SiteRenderer from '@/components/site-renderer'
import { notFound, redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

/** The one builder-managed website is always served at the domain root. */
export default async function Home() {
  const supabase = await createClient()
  if (!supabase) notFound()

  const { data: website } = await supabase
    .from('websites')
    .select('business_id, is_published, businesses(slug)')
    .eq('is_primary', true)
    .maybeSingle()

  if (!website) notFound()

  // When custom website is disabled, redirect to dashboard or login
  if (website.is_published === false) {
    const { data: { user } } = await supabase.auth.getUser()
    redirect(user ? '/admin' : '/login')
  }

  const embedded = (website as { businesses?: { slug?: string } | { slug?: string }[] } | null)?.businesses
  const slug = Array.isArray(embedded) ? embedded[0]?.slug : embedded?.slug
  if (!slug) notFound()
  return <SiteRenderer slug={slug} />
}
