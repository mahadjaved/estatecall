'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { Business, Listing, Website } from '@/types'
import SiteHome from '@/components/site/SiteHome'

export default function SitePage() {
  const params = useParams()
  const slug = params.slug as string
  const [business, setBusiness] = useState<Business | null>(null)
  const [website, setWebsite] = useState<Website | null>(null)
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchData() {
      const supabase = createClient()
      const { data: biz } = await supabase.from('businesses').select('*').eq('slug', slug).single()
      if (biz) {
        setBusiness(biz)
        const { data: site } = await supabase.from('websites').select('*').eq('business_id', biz.id).single()
        if (site) setWebsite(site as unknown as Website)
        const { data: featured } = await supabase
          .from('listings')
          .select('*')
          .eq('business_id', biz.id)
          .eq('is_active', true)
          .eq('is_featured', true)
          .order('created_at', { ascending: false })
          .limit(8)
        if (featured && featured.length > 0) {
          setListings(featured as Listing[])
        } else {
          // Fall back to the most recent active listings so the portfolio
          // never renders empty for a business with live inventory.
          const { data: recent } = await supabase
            .from('listings')
            .select('*')
            .eq('business_id', biz.id)
            .eq('is_active', true)
            .order('created_at', { ascending: false })
            .limit(8)
          setListings((recent ?? []) as Listing[])
        }
      }
      setLoading(false)
    }
    fetchData()
  }, [slug])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: '#9A7B4F' }} strokeWidth={1.5} />
      </div>
    )
  }

  if (!business) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <div className="text-center">
          <p className="text-[11px] uppercase tracking-[0.3em]" style={{ color: '#9A7B4F' }}>404</p>
          <h1 className="mt-3 text-[32px] font-medium" style={{ fontFamily: "'Cormorant Garamond', serif", color: '#1C1B19' }}>
            Site not found
          </h1>
          <p className="mt-2 text-[14px]" style={{ color: '#6B675F' }}>This business page doesn&rsquo;t exist.</p>
        </div>
      </div>
    )
  }

  return <SiteHome business={business} website={website} listings={listings} slug={slug} />
}
