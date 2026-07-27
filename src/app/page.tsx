import { createClient } from '@/lib/supabase/server'
import SiteRenderer from '@/components/site-renderer'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

/** The one builder-managed website is always served at the domain root. */
export default async function Home() {
  const supabase = await createClient()
  if (!supabase) notFound()

  const { data: website } = await supabase
    .from('websites')
    .select('business_id, businesses(slug)')
    .eq('is_primary', true)
    .maybeSingle()

  const embedded = (website as { businesses?: { slug?: string } | { slug?: string }[] } | null)?.businesses
  const slug = Array.isArray(embedded) ? embedded[0]?.slug : embedded?.slug
  if (!slug) notFound()
  return <SiteRenderer slug={slug} />
}
