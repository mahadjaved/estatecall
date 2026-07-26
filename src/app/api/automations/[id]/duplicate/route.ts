/** POST /api/automations/:id/duplicate → paused copy, steps included. */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { getAutomation } from '@/lib/automations/service'
import { insertSteps } from '@/lib/automations/steps-tree'
import type { BuilderStepInput } from '@/lib/automations/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const source = await getAutomation(auth.businessId, id)
  if (!source) return NextResponse.json({ error: 'Automation not found' }, { status: 404 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('automations')
    .insert({
      business_id: auth.businessId,
      created_by: auth.userId,
      name: `${source.name} (copy)`.slice(0, 120),
      description: source.description,
      trigger_type: source.trigger_type,
      trigger_config: source.trigger_config,
      // Copies always start paused so a duplicate never fires by surprise.
      is_active: false,
      stop_ai_reply: source.stop_ai_reply,
    })
    .select('*')
    .single()

  if (error || !data) {
    return NextResponse.json({ error: error?.message || 'Could not duplicate' }, { status: 500 })
  }

  // Drop the source ids so the copy gets fresh ones.
  const strip = (nodes: typeof source.steps): BuilderStepInput[] =>
    nodes.map((n) => ({
      step_type: n.step_type,
      step_config: n.step_config,
      branches: { yes: strip(n.branches.yes), no: strip(n.branches.no) },
    }))

  const stepError = await insertSteps((data as { id: string }).id, strip(source.steps))
  if (stepError) return NextResponse.json({ error: stepError }, { status: 500 })

  return NextResponse.json({ automation: data }, { status: 201 })
}
