import { createClient } from '@supabase/supabase-js'
import type { Business, Agent } from '@/types'

function getServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )
}

export async function getBusinessBySlug(slug: string): Promise<Business | null> {
  try {
    const supabase = getServiceClient()
    const { data, error } = await supabase
      .from('businesses')
      .select('*')
      .eq('slug', slug)
      .single()

    if (error) {
      console.error('Error fetching business by slug:', error.message)
      return null
    }

    return data as Business
  } catch (error) {
    console.error('getBusinessBySlug error:', error)
    return null
  }
}

export async function getBusinessById(id: string): Promise<Business | null> {
  try {
    const supabase = getServiceClient()
    const { data, error } = await supabase
      .from('businesses')
      .select('*')
      .eq('id', id)
      .single()

    if (error) {
      console.error('Error fetching business by id:', error.message)
      return null
    }

    return data as Business
  } catch (error) {
    console.error('getBusinessById error:', error)
    return null
  }
}

export interface WidgetConfig {
  business: Business
  agents: Pick<Agent, 'id' | 'name' | 'is_active'>[]
}

export async function getWidgetConfig(businessId: string): Promise<WidgetConfig | null> {
  try {
    const supabase = getServiceClient()

    const { data: business, error: businessError } = await supabase
      .from('businesses')
      .select('*')
      .eq('id', businessId)
      .single()

    if (businessError || !business) {
      console.error('Error fetching widget business:', businessError?.message)
      return null
    }

    const { data: agents, error: agentsError } = await supabase
      .from('agents')
      .select('id, name, is_active')
      .eq('business_id', businessId)
      .eq('is_active', true)

    if (agentsError) {
      console.error('Error fetching widget agents:', agentsError.message)
    }

    return {
      business: business as Business,
      agents: (agents || []) as Pick<Agent, 'id' | 'name' | 'is_active'>[],
    }
  } catch (error) {
    console.error('getWidgetConfig error:', error)
    return null
  }
}
