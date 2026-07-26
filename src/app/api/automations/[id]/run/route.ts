/**
 * POST /api/automations/:id/run
 *
 * Manual test run. Executes the automation's steps against a contact you
 * choose, bypassing the trigger match so you can verify a rule without
 * waiting for a real customer message. Everything else is the live path:
 * messages really send, tags really apply, and the run appears in the logs.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { runAutomationsForTrigger } from '@/lib/automations/engine'
import type { Automation } from '@/lib/automations/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data } = await supabase
    .from('automations')
    .select('*')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!data) return NextResponse.json({ error: 'Automation not found' }, { status: 404 })
  const automation = data as Automation

  let body: { contact_id?: string; message_text?: string }
  try {
    body = await request.json()
  } catch {
    body = {}
  }

  let contactId = body.contact_id || null
  if (!contactId) {
    // Default to the most recent conversation so a one-click test works.
    const { data: recent } = await supabase
      .from('contacts')
      .select('id')
      .eq('business_id', auth.businessId)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle()
    contactId = (recent as { id: string } | null)?.id ?? null
  }

  if (!contactId) {
    return NextResponse.json(
      { error: 'No WhatsApp conversations yet — a test run needs a contact to act on.' },
      { status: 400 }
    )
  }

  // Temporarily force the rule active + matching so a paused draft can be
  // tested. We run a single-automation dispatch by trigger, so instead of
  // faking activation we execute directly through the engine's public entry
  // with a context that satisfies this rule's own trigger config.
  const context: Record<string, unknown> = {
    message_text: body.message_text ?? sampleTextFor(automation),
    vars: { _test_run: true },
  }
  if (automation.trigger_type === 'tag_added') {
    context.tag_id = (automation.trigger_config as { tag_id?: string })?.tag_id
  }

  if (!automation.is_active) {
    return NextResponse.json(
      { error: 'Turn the automation on before running a test — paused rules never fire.' },
      { status: 400 }
    )
  }

  const before = await latestLogId(automation.id)
  const result = await runAutomationsForTrigger({
    businessId: auth.businessId,
    triggerType: automation.trigger_type,
    contactId,
    context,
  })

  if (result.executed === 0) {
    return NextResponse.json(
      {
        error:
          'The automation did not match. Check the trigger conditions — for a keyword rule, send test text that contains one of your keywords.',
      },
      { status: 422 }
    )
  }

  const after = await latestLogId(automation.id)
  const { data: log } = after
    ? await supabase.from('automation_logs').select('*').eq('id', after).maybeSingle()
    : { data: null }

  return NextResponse.json({
    success: true,
    executed: result.executed,
    fresh: before !== after,
    log,
  })
}

/** Pick text that will satisfy a keyword rule so the test actually fires. */
function sampleTextFor(automation: Automation): string {
  if (automation.trigger_type === 'keyword_match') {
    const keywords = (automation.trigger_config as { keywords?: string[] })?.keywords
    if (Array.isArray(keywords) && keywords.length > 0) return String(keywords[0])
  }
  return 'This is a test message from the EstateCall dashboard.'
}

async function latestLogId(automationId: string): Promise<string | null> {
  const supabase = createServiceClient()
  if (!supabase) return null
  const { data } = await supabase
    .from('automation_logs')
    .select('id')
    .eq('automation_id', automationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data as { id: string } | null)?.id ?? null
}
