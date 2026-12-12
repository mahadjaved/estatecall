import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const slug = searchParams.get('slug')

    if (!slug) {
      return NextResponse.json({ error: 'slug parameter is required' }, { status: 400 })
    }

    const supabase = createServiceClient()
    if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    const context = await resolveDeploymentBusiness(supabase, { slugs: [slug] })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })

    const { data: business, error } = await supabase
      .from('businesses')
      .select('id, slug, name, brand_name, logo_url, phone, email, website, address')
      .eq('id', context.business.id)
      .single()
    if (error || !business) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

    const { data: agents } = await supabase
      .from('agents')
      .select('id, name, is_active')
      .eq('business_id', business.id)
      .eq('is_active', true)

    return NextResponse.json({ business, agents: agents || [] })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
