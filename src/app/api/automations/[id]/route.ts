/**
 * GET    /api/automations/:id  → automation + nested step tree
 * PATCH  /api/automations/:id  → update metadata, trigger, steps, active flag
 * DELETE /api/automations/:id
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { getAutomation } from '@/lib/automations/service'
import { loadStepsTree, replaceSteps } from '@/lib/automations/steps-tree'
import { TRIGGER_META } from '@/lib/automations/meta'
import {
  validateStepsForActivation,
  validateTriggerForActivation,
} from '@/lib/automations/validate'
import type { Automation, AutomationTriggerType, BuilderStepInput } from '@/lib/automations/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const automation = await getAutomation(auth.businessId, id)
  if (!automation) return NextResponse.json({ error: 'Automation not found' }, { status: 404 })

  return NextResponse.json({ automation })
}

interface PatchBody {
  name?: string
  description?: string | null
  trigger_type?: string
  trigger_config?: Record<string, unknown>
  is_active?: boolean
  stop_ai_reply?: boolean
  steps?: BuilderStepInput[]
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: existingRow } = await supabase
    .from('automations')
    .select('*')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!existingRow) return NextResponse.json({ error: 'Automation not found' }, { status: 404 })
  const existing = existingRow as Automation

  let body: PatchBody
  try {
    body = (await request.json()) as PatchBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const triggerType = body.trigger_type ?? existing.trigger_type
  if (!(triggerType in TRIGGER_META)) {
    return NextResponse.json({ error: 'Unknown trigger type' }, { status: 400 })
  }
  const triggerConfig = body.trigger_config ?? existing.trigger_config
  const willBeActive = body.is_active ?? existing.is_active

  // Validate against whatever the automation will look like after this
  // patch: the posted steps if given, otherwise what is already stored.
  if (willBeActive) {
    const steps = body.steps ?? (await loadStepsTree(id))
    const issues = [
      ...validateTriggerForActivation(triggerType as AutomationTriggerType, triggerConfig),
      ...validateStepsForActivation(steps as BuilderStepInput[]),
    ]
    if (issues.length > 0) {
      return NextResponse.json(
        { error: 'This automation cannot go live yet.', issues },
        { status: 400 }
      )
    }
  }

  const patch: Record<string, unknown> = {}
  if (body.name !== undefined) {
    const name = String(body.name).trim()
    if (!name) return NextResponse.json({ error: 'A name is required' }, { status: 400 })
    patch.name = name.slice(0, 120)
  }
  if (body.description !== undefined) {
    patch.description = body.description ? String(body.description).slice(0, 400) : null
  }
  if (body.trigger_type !== undefined) patch.trigger_type = triggerType
  if (body.trigger_config !== undefined) patch.trigger_config = triggerConfig
  if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active)
  if (body.stop_ai_reply !== undefined) patch.stop_ai_reply = Boolean(body.stop_ai_reply)

  if (Object.keys(patch).length > 0) {
    const { error } = await supabase
      .from('automations')
      .update(patch)
      .eq('id', id)
      .eq('business_id', auth.businessId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (body.steps !== undefined) {
    const stepError = await replaceSteps(id, body.steps)
    if (stepError) return NextResponse.json({ error: stepError }, { status: 500 })
  }

  const automation = await getAutomation(auth.businessId, id)
  return NextResponse.json({ automation })
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { error } = await supabase
    .from('automations')
    .delete()
    .eq('id', id)
    .eq('business_id', auth.businessId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
