import { isDenied, requireAnyPermission } from '@/lib/business/require-role'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  const auth = await requireAnyPermission(['viewings', 'schedule'], 'full')
  if (isDenied(auth)) return auth.response

  try {
    const body = await request.json()
    const { appointment_id } = body

    if (!appointment_id) {
      return NextResponse.json({ error: 'appointment_id is required' }, { status: 400 })
    }

    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data, error } = await supabase
      .from('appointments')
      .update({ status: 'completed' })
      .eq('id', appointment_id)
      .eq('business_id', auth.businessId)
      .select()
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ appointment: data })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
