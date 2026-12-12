import { notFound } from 'next/navigation'
import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import PublicListingDetail from '@/components/public-site/pages/listings/[id]/page'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const context = await resolveDeploymentBusiness(createServiceClient())
  if (!context.business) notFound()
  return <PublicListingDetail businessId={context.business.id} />
}
