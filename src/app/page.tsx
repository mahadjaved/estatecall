import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import SiteRenderer from '@/components/site-renderer'
import { notFound, redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

/**
 * Is the builder website switched off?
 *
 * Read with the service client on purpose. The public RLS policy on
 * `websites` is `USING (is_published = true)`, so the moment the site is
 * disabled the row stops being visible to anon — a session-scoped read comes
 * back empty and is indistinguishable from "no site was ever created". That
 * ambiguity used to send visitors to a 404 instead of the dashboard.
 *
 * Only the boolean is read, and only to choose between redirecting and
 * rendering, so no private content crosses the RLS boundary.
 *
 * Returns null when the deployment has no service key or no primary site, in
 * which case the caller falls back to the session-scoped read.
 */
async function isWebsiteDisabled(): Promise<boolean | null> {
  const service = createServiceClient()
  if (!service) return null

  const { data } = await service
    .from('websites')
    .select('is_published')
    .eq('is_primary', true)
    .limit(1)
    .maybeSingle()

  if (!data) return null
  return (data as { is_published?: boolean }).is_published === false
}

/** The one builder-managed website is always served at the domain root. */
export default async function Home() {
  const supabase = await createClient()
  if (!supabase) notFound()

  // Checked before anything else: when the builder is off there is nothing to
  // render here, and /admin bounces to /login on its own for signed-out
  // visitors, so this one destination covers both cases.
  if (await isWebsiteDisabled()) {
    redirect('/admin')
  }

  const { data: website } = await supabase
    .from('websites')
    .select('business_id, is_published, businesses(slug)')
    .eq('is_primary', true)
    .maybeSingle()

  if (!website) notFound()

  // Fallback for a deployment without a service key, where the check above
  // returned null and the disabled site is still visible to this session.
  if (website.is_published === false) {
    redirect('/admin')
  }

  const embedded = (website as { businesses?: { slug?: string } | { slug?: string }[] } | null)?.businesses
  const slug = Array.isArray(embedded) ? embedded[0]?.slug : embedded?.slug
  if (!slug) notFound()
  return <SiteRenderer slug={slug} />
}
