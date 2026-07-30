import { NextResponse } from 'next/server'
import { createClient as createSsrClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const slug = searchParams.get('slug')

    if (!slug) {
      return NextResponse.json({ error: 'slug parameter is required' }, { status: 400 })
    }

    // Service role first: the public-read policy on businesses only exposes
    // rows behind a *published* site, which would 404 this bootstrap exactly
    // when the owner disabled the built-in website builder — the case the
    // embeddable widget exists for.
    const supabase = createServiceClient() || (await createSsrClient())

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: business, error } = await supabase
      .from('businesses')
      .select('*')
      .eq('slug', slug)
      .single()

    if (error || !business) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404 })
    }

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
