'use client'

import type { Listing, Website } from '@/types'
import SiteHome from '@/components/site/SiteHome'

interface Props {
  website: Website
  businessName: string
  businessSlug: string
  listings: Listing[]
}

/**
 * Builder live preview — renders the exact same SiteHome composition that
 * visitors see, inside a containing block so the fixed header/overlays stay
 * within the preview pane. The floating chat widget is suppressed here
 * (it would otherwise cover the builder controls).
 */
export default function SitePreview({ website, businessName, businessSlug, listings }: Props) {
  const business = {
    id: 'preview',
    user_id: 'preview',
    name: businessName,
    slug: businessSlug,
    logo_url: website.logo_url,
    phone: '(555) 010-2030',
    email: `hello@${businessSlug}.example`,
    website: null,
    address: '12 Gallery Row, Suite 4',
    created_at: new Date().toISOString(),
  }

  return (
    <div style={{ transform: 'scale(1)' }} className="relative overflow-hidden">
      <SiteHome business={business} website={website} listings={listings} slug={businessSlug} preview />
    </div>
  )
}
