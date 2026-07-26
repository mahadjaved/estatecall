/** GET /api/automations/:id/logs → recent runs with per-step detail. */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { AutomationLog } from '@/lib/automations/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const limit = Math.min(Number(new URL(request.url).searchParams.get('limit')) || 50, 200)

  const { data, error } = await supabase
    .from('automation_logs')
    .select('*')
    .eq('automation_id', id)
    .eq('business_id', auth.businessId)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const logs = (data || []) as AutomationLog[]

  // Resolve contact labels in one query so the log table can name people.
  const contactIds = [...new Set(logs.map((l) => l.contact_id).filter(Boolean))] as string[]
  const contacts: Record<string, { name: string | null; phone_number: string }> = {}
  if (contactIds.length > 0) {
    const { data: rows } = await supabase
      .from('contacts')
      .select('id, name, phone_number')
      .in('id', contactIds)
    for (const row of (rows || []) as Array<{ id: string; name: string | null; phone_number: string }>) {
      contacts[row.id] = { name: row.name, phone_number: row.phone_number }
    }
  }

  return NextResponse.json({ logs, contacts })
}
