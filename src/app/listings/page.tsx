import { notFound } from 'next/navigation'
import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import PublicListings from '@/components/public-site/pages/listings/page'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const context = await resolveDeploymentBusiness(createServiceClient())
  if (!context.business) notFound()
  return <PublicListings businessId={context.business.id} />
}
