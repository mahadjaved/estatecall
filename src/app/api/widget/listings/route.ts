import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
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

    const serviceClient = createServiceClient()
    const anonClient = await createClient()
    const supabase = serviceClient || anonClient

    if (!supabase) {
      return NextResponse.json({ listings: [] })
    }

    const { data: business, error: bizError } = await supabase
      .from('businesses')
      .select('id')
      .eq('slug', slug)
      .maybeSingle()

    if (bizError || !business) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404 })
    }

    let q = supabase
      .from('listings')
      .select('*')
      .eq('business_id', (business as { id: string }).id)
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
