import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const slug = searchParams.get('slug')
    const query = searchParams.get('q')
    const propertyType = searchParams.get('type')
    const minPrice = searchParams.get('min_price')
    const maxPrice = searchParams.get('max_price')
    const bedrooms = searchParams.get('bedrooms')

    if (!slug) {
      return NextResponse.json({ error: 'slug parameter is required' }, { status: 400 })
    }

    const supabase = createServiceClient()
    if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    const context = await resolveDeploymentBusiness(supabase, { slugs: [slug] })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })
    const { business } = context

    let q = supabase
      .from('listings')
      .select('*')
      .eq('business_id', business.id)
      .eq('is_active', true)
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false })

    if (query) {
      q = q.or(`title.ilike.%${query}%,city.ilike.%${query}%,street_address.ilike.%${query}%`)
    }
    if (propertyType) {
      q = q.eq('property_type', propertyType)
    }
    if (minPrice) {
      q = q.gte('price', Number(minPrice))
    }
    if (maxPrice) {
      q = q.lte('price', Number(maxPrice))
    }
    if (bedrooms) {
      q = q.gte('bedrooms', Number(bedrooms))
    }

    const { data: listings, error } = await q

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ listings: listings || [] })
  } catch (err) {
    console.error('[widget/listings] error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
