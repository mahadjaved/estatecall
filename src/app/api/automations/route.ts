/**
 * GET  /api/automations  → every automation for the signed-in business
 * POST /api/automations  → create one, optionally seeded from a template
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { getTemplate } from '@/lib/automations/templates'
import { insertSteps } from '@/lib/automations/steps-tree'
import { listAutomations, loadRunStats } from '@/lib/automations/service'
import {
  validateStepsForActivation,
  validateTriggerForActivation,
} from '@/lib/automations/validate'
import { TRIGGER_META } from '@/lib/automations/meta'
import type { AutomationTriggerType, BuilderStepInput } from '@/lib/automations/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const [automations, stats] = await Promise.all([
    listAutomations(auth.businessId),
    loadRunStats(auth.businessId),
  ])

  return NextResponse.json({ automations, stats })
}

interface CreateBody {
  name?: string
  description?: string
  trigger_type?: string
  trigger_config?: Record<string, unknown>
  is_active?: boolean
  stop_ai_reply?: boolean
  steps?: BuilderStepInput[]
  template?: string
}

export async function POST(request: NextRequest) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  let body: CreateBody
  try {
    body = (await request.json()) as CreateBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  let name = (body.name || '').trim()
  let description = body.description ?? null
  let triggerType = body.trigger_type
  let triggerConfig = body.trigger_config
  let steps = body.steps

  // Template seed: only when the caller did not supply their own steps.
  if (body.template && (!steps || steps.length === 0)) {
    const template = getTemplate(body.template)
    if (!template) return NextResponse.json({ error: 'Unknown template' }, { status: 400 })
    name = name || template.name
    description = description ?? template.description
    triggerType = triggerType || template.trigger_type
    triggerConfig = triggerConfig ?? template.trigger_config
    steps = template.steps
  }

  if (!name) return NextResponse.json({ error: 'A name is required' }, { status: 400 })
  if (!triggerType || !(triggerType in TRIGGER_META)) {
    return NextResponse.json({ error: 'A valid trigger is required' }, { status: 400 })
  }

  if (body.is_active) {
    const issues = [
      ...validateTriggerForActivation(triggerType as AutomationTriggerType, triggerConfig ?? {}),
      ...validateStepsForActivation(steps ?? []),
    ]
    if (issues.length > 0) {
      return NextResponse.json(
        { error: 'This automation cannot go live yet.', issues },
        { status: 400 }
      )
    }
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('automations')
    .insert({
      business_id: auth.businessId,
      created_by: auth.userId,
      name: name.slice(0, 120),
      description: description ? String(description).slice(0, 400) : null,
      trigger_type: triggerType,
      trigger_config: triggerConfig ?? {},
      is_active: Boolean(body.is_active),
      stop_ai_reply: body.stop_ai_reply ?? true,
    })
    .select('*')
    .single()

  if (error || !data) {
    return NextResponse.json({ error: error?.message || 'Could not create the automation' }, { status: 500 })
  }

  if (steps && steps.length > 0) {
    const stepError = await insertSteps((data as { id: string }).id, steps)
    if (stepError) return NextResponse.json({ error: stepError }, { status: 500 })
  }

  return NextResponse.json({ automation: data }, { status: 201 })
}
