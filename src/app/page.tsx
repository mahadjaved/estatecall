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

  const { data: primary, error } = await supabase
    .from('websites')
    .select('business_id, is_published, businesses(slug)')
    .eq('is_primary', true)
    .limit(1)
    .maybeSingle()

  if (error) {
    // Never blank the homepage on a database error — fall through to the
    // landing page and leave a breadcrumb for the operator.
    console.error('[homepage] could not resolve the primary website:', error.message)
  }

  // PostgREST returns the embedded relation as an object or a single-element
  // array depending on how it infers the relationship — handle both.
  const embedded = (primary as { businesses?: { slug?: string } | { slug?: string }[] } | null)?.businesses
  const slug = Array.isArray(embedded) ? embedded[0]?.slug : embedded?.slug

  if (slug && (primary as { is_published?: boolean } | null)?.is_published) {
    return <SiteRenderer slug={slug} />
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  return <PlatformLanding signedIn={Boolean(user)} />
}
