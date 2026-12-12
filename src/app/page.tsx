import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import SiteRenderer from '@/components/site-renderer'
import { notFound, redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const db = createServiceClient()
  if (!db) notFound()
  const context = await resolveDeploymentBusiness(db)
  if (!context.business) notFound()

  const { data: website, error } = await db
    .from('websites')
    .select('is_published')
    .eq('business_id', context.business.id)
    .eq('is_primary', true)
    .maybeSingle()

  if (error || !website) notFound()
  if (website.is_published === false) redirect('/admin')
  return <SiteRenderer slug={context.business.slug} />
}
