import { createClient } from '@/lib/supabase/server'
import SiteRenderer from '@/components/site-renderer'
import PlatformLanding from '@/components/platform-landing'

export const dynamic = 'force-dynamic'

/**
 * Platform homepage.
 *
 * If an owner has designated one of their builder-made websites as the primary
 * site, that site is served at "/". Otherwise we fall back to the product
 * landing page so a fresh install still has something meaningful at the root.
 */
export default async function Home() {
  const supabase = await createClient()

  if (!supabase) return <PlatformLanding signedIn={false} />

  const { data: primary } = await supabase
    .from('websites')
    .select('business_id, is_published, businesses(slug)')
    .eq('is_primary', true)
    .limit(1)
    .maybeSingle()

  const slug = (primary as { businesses?: { slug?: string } } | null)?.businesses?.slug

  if (slug && (primary as { is_published?: boolean }).is_published) {
    return <SiteRenderer slug={slug} />
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  return <PlatformLanding signedIn={Boolean(user)} />
}
