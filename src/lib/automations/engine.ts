/**
 * Automation engine.
 *
 * Dispatch model (ported from wacrm, rewired onto EstateCall's tables):
 *
 *   webhook / inbox action
 *        → runAutomationsForTrigger({ businessId, triggerType, contactId })
 *        → for each matching active automation: create a log row, walk its
 *          steps in order, recording a result per step
 *        → a `wait` step parks the run in automation_pending_executions;
 *          /api/automations/cron resumes it once run_at is due
 *
 * Every outbound message goes through the same `sendAndRecordText` /
 * `sendAndRecordTemplate` path the inbox uses, so automation replies land in
 * the WhatsApp Web transcript with real delivery statuses.
 *
 * This module must never throw: the webhook calls it fire-and-forget, and a
 * failing rule must not stop Meta getting its 200 OK.
 */

import { getConfigByBusinessId } from '@/lib/whatsapp/config'
import { sendAndRecordTemplate, sendAndRecordText } from '@/lib/whatsapp/outbound'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import {
  disableAutoReply,
  enableAutoReply,
  setBotStatus,
} from '@/lib/whatsapp/store'
import type { StoredContact } from '@/lib/whatsapp/types'
import type {
  Automation,
  AutomationLogStepResult,
  AutomationStep,
  AutomationTriggerType,
  AssignConversationStepConfig,
  ConditionStepConfig,
  KeywordMatchTriggerConfig,
  NotifyTeamStepConfig,
  SendMessageStepConfig,
  SendTemplateStepConfig,
  SendWebhookStepConfig,
  SetConversationStatusStepConfig,
  TagStepConfig,
  TagTriggerConfig,
  UpdateContactFieldStepConfig,
  UpdateLeadStatusStepConfig,
  WaitStepConfig,
} from './types'

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export interface AutomationContext {
  /** Inbound message text — drives keyword_match and message_content. */
  message_text?: string
  /** The tag that was just added, for the tag_added trigger. */
  tag_id?: string
  /** Who the conversation was assigned to, for conversation_assigned. */
  agent_id?: string
  /** Arbitrary values available to {{ vars.* }} interpolation. */
  vars?: Record<string, unknown>
}

export interface DispatchInput {
  businessId: string
  triggerType: AutomationTriggerType
  contactId?: string | null
  context?: AutomationContext
}

export interface DispatchResult {
  /** Automations that matched the trigger and ran. */
  executed: number
  /** True when a rule that ran asked to suppress the AI auto-reply. */
  suppressAiReply: boolean
}

/** Depth guard: an add_tag step can re-trigger tag_added automations. */
const MAX_TAG_CHAIN_DEPTH = 3

export async function runAutomationsForTrigger(input: DispatchInput): Promise<DispatchResult> {
  const result: DispatchResult = { executed: 0, suppressAiReply: false }

  try {
    const supabase = createServiceClient()
    if (!supabase) return result

    // The engine runs with the service-role key, which bypasses RLS, and
    // contactId can come from a caller-supplied body (the manual run
    // endpoint). Verify the contact really belongs to this business before
    // any step can touch it.
    if (input.contactId) {
      const { data: owned } = await supabase
        .from('contacts')
        .select('id')
        .eq('id', input.contactId)
        .eq('business_id', input.businessId)
        .maybeSingle()
      if (!owned) {
        console.warn('[automations] refusing dispatch: contact not in business', input.contactId)
        return result
      }
    }

    const { data, error } = await supabase
      .from('automations')
      .select('*')
      .eq('business_id', input.businessId)
      .eq('trigger_type', input.triggerType)
      .eq('is_active', true)
      .order('created_at', { ascending: true })

    if (error) {
      console.error('[automations] fetch failed:', error.message)
      return result
    }

    const automations = (data || []) as Automation[]
    if (automations.length === 0) return result

    for (const automation of automations) {
      if (!triggerMatches(automation, input.context)) continue
      try {
        const outcome = await executeAutomation(automation, input)
        result.executed += 1
        if (automation.stop_ai_reply && outcome.sentMessage) result.suppressAiReply = true
      } catch (err) {
        console.error('[automations] execution failed:', automation.id, err)
      }
    }
  } catch (err) {
    console.error('[automations] dispatch failed:', err)
  }

  return result
}

/** Does this rule's trigger config match the event we were handed? */
export function triggerMatches(automation: Automation, ctx: AutomationContext | undefined): boolean {
  if (automation.trigger_type === 'keyword_match') {
    const cfg = automation.trigger_config as unknown as KeywordMatchTriggerConfig
    const keywords = Array.isArray(cfg?.keywords) ? cfg.keywords : []
    if (keywords.length === 0) return false
    const text = String(ctx?.message_text ?? '')
    if (!text.trim()) return false
    const haystack = cfg.case_sensitive ? text : text.toLowerCase()
    return keywords.some((raw) => {
      const needle = cfg.case_sensitive ? raw : String(raw).toLowerCase()
      if (!needle.trim()) return false
      return (cfg.match_type ?? 'contains') === 'exact'
        ? haystack.trim() === needle.trim()
        : haystack.includes(needle)
    })
  }

  if (automation.trigger_type === 'tag_added') {
    const cfg = automation.trigger_config as unknown as TagTriggerConfig
    return Boolean(ctx?.tag_id && cfg?.tag_id && cfg.tag_id === ctx.tag_id)
  }

  return true
}

/* ------------------------------------------------------------------ */
/* Execution                                                           */
/* ------------------------------------------------------------------ */

interface ExecuteArgs {
  automation: Automation
  contactId: string | null
  context: AutomationContext
  parentStepId: string | null
  branch: 'yes' | 'no' | null
  startPosition: number
  logId: string | null
  triggerEvent: string
  /** Mutated by send steps so the caller can suppress the AI reply. */
  flags: { sentMessage: boolean }
}

async function executeAutomation(
  automation: Automation,
  input: DispatchInput
): Promise<{ sentMessage: boolean }> {
  const supabase = createServiceClient()
  if (!supabase) return { sentMessage: false }

  const { data: log } = await supabase
    .from('automation_logs')
    .insert({
      automation_id: automation.id,
      business_id: automation.business_id,
      contact_id: input.contactId ?? null,
      trigger_event: input.triggerType,
      steps_executed: [],
      status: 'success',
    })
    .select('id')
    .single()

  const flags = { sentMessage: false }

  await executeStepsFrom({
    automation,
    contactId: input.contactId ?? null,
    context: input.context ?? {},
    parentStepId: null,
    branch: null,
    startPosition: 0,
    logId: (log as { id: string } | null)?.id ?? null,
    triggerEvent: input.triggerType,
    flags,
  })

  const { error: rpcError } = await supabase.rpc('increment_automation_execution_count', {
    p_automation_id: automation.id,
  })
  if (rpcError) {
    // Fallback for databases where the migration's function is missing.
    await supabase
      .from('automations')
      .update({
        execution_count: (automation.execution_count ?? 0) + 1,
        last_executed_at: new Date().toISOString(),
      })
      .eq('id', automation.id)
  }

  return flags
}

async function executeStepsFrom(args: ExecuteArgs): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  let query = supabase
    .from('automation_steps')
    .select('*')
    .eq('automation_id', args.automation.id)
    .gte('position', args.startPosition)
    .order('position', { ascending: true })

  query =
    args.parentStepId === null
      ? query.is('parent_step_id', null)
      : query.eq('parent_step_id', args.parentStepId).eq('branch', args.branch ?? 'yes')

  const { data, error } = await query

  if (error) {
    await finalizeLog(args.logId, 'failed', error.message)
    return
  }

  const steps = (data || []) as AutomationStep[]
  if (steps.length === 0) {
    if (args.parentStepId === null) await finalizeLog(args.logId, 'success', null)
    return
  }

  const results: AutomationLogStepResult[] = []
  let status: 'success' | 'partial' | 'failed' = 'success'
  let errorMessage: string | null = null

  for (const step of steps) {
    // `wait` suspends this scope: enqueue and hand off to the cron drainer.
    if (step.step_type === 'wait') {
      const cfg = step.step_config as unknown as WaitStepConfig
      await supabase.from('automation_pending_executions').insert({
        automation_id: args.automation.id,
        business_id: args.automation.business_id,
        contact_id: args.contactId,
        log_id: args.logId,
        parent_step_id: args.parentStepId,
        branch: args.branch,
        next_step_position: step.position + 1,
        context: args.context,
        run_at: new Date(Date.now() + waitMs(cfg)).toISOString(),
        status: 'pending',
      })
      results.push({
        step_id: step.id,
        step_type: step.step_type,
        status: 'success',
        detail: `waiting ${cfg.amount} ${cfg.unit}`,
      })
      await appendResults(args.logId, results, 'partial', errorMessage)
      return
    }

    try {
      if (step.step_type === 'condition') {
        const taken = await evaluateCondition(step.step_config as unknown as ConditionStepConfig, args)
        results.push({
          step_id: step.id,
          step_type: 'condition',
          status: 'success',
          detail: `took the "${taken ? 'yes' : 'no'}" branch`,
        })
        // Flush before descending: the branch appends its own results, and
        // without this the nested steps would be written to the log ahead of
        // the condition that chose them, making runs read out of order.
        await appendResults(args.logId, results, null, errorMessage)
        results.length = 0
        await executeStepsFrom({
          ...args,
          parentStepId: step.id,
          branch: taken ? 'yes' : 'no',
          startPosition: 0,
        })
        continue
      }

      const detail = await runStep(step, args)
      results.push({ step_id: step.id, step_type: step.step_type, status: 'success', detail })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      results.push({ step_id: step.id, step_type: step.step_type, status: 'failed', detail: message })
      status = 'failed'
      errorMessage = message
      break
    }
  }

  if (args.parentStepId === null) await appendResults(args.logId, results, status, errorMessage)
  // Nested branch: append results but let the parent scope own the status,
  // except for a hard failure which must bubble up.
  else await appendResults(args.logId, results, status === 'failed' ? 'failed' : null, errorMessage)
}

/* ------------------------------------------------------------------ */
/* Steps                                                               */
/* ------------------------------------------------------------------ */

async function runStep(step: AutomationStep, args: ExecuteArgs): Promise<string> {
  const supabase = createServiceClient()
  if (!supabase) throw new Error('Database not configured')

  const businessId = args.automation.business_id

  switch (step.step_type) {
    case 'send_message': {
      const cfg = step.step_config as unknown as SendMessageStepConfig
      const contact = await requireContact(args)
      const text = interpolate(cfg.text || '', args, contact)
      if (!text.trim()) throw new Error('Message text is empty')

      const config = await getConfigByBusinessId(businessId)
      if (!config) throw new Error('WhatsApp is not configured for this business')

      const sent = await sendAndRecordText(config, {
        contactId: contact.id,
        to: contact.phone_number,
        content: text,
        sender: 'bot',
      })
      if (!sent.ok) throw new Error(sent.error || 'WhatsApp send failed')
      args.flags.sentMessage = true
      return `message sent to ${contact.phone_number}`
    }

    case 'send_template': {
      const cfg = step.step_config as unknown as SendTemplateStepConfig
      if (!cfg.template_name) throw new Error('send_template needs a template name')
      const contact = await requireContact(args)

      const config = await getConfigByBusinessId(businessId)
      if (!config) throw new Error('WhatsApp is not configured for this business')

      const sent = await sendAndRecordTemplate(config, {
        contactId: contact.id,
        to: contact.phone_number,
        templateName: cfg.template_name,
        languageCode: cfg.language || 'en_US',
        bodyParameters: (cfg.parameters || []).map((p) => interpolate(String(p), args, contact)),
      })
      if (!sent.ok) throw new Error(sent.error || 'WhatsApp template send failed')
      args.flags.sentMessage = true
      return `template "${cfg.template_name}" sent`
    }

    case 'add_tag': {
      const cfg = step.step_config as unknown as TagStepConfig
      const contact = await requireContact(args)
      if (!cfg.tag_id) throw new Error('add_tag needs a tag')

      const { data: tag } = await supabase
        .from('tags')
        .select('id, name')
        .eq('id', cfg.tag_id)
        .eq('business_id', businessId)
        .maybeSingle()
      if (!tag) throw new Error('Tag not found for this business')

      const { data: existing } = await supabase
        .from('contact_tags')
        .select('tag_id')
        .eq('contact_id', contact.id)
        .eq('tag_id', cfg.tag_id)
        .maybeSingle()

      if (existing) return `tag "${(tag as { name: string }).name}" already present`

      const { error } = await supabase
        .from('contact_tags')
        .insert({ contact_id: contact.id, tag_id: cfg.tag_id })
      if (error) throw new Error(error.message)

      // Chain into tag_added automations, with a depth guard so two rules
      // that tag each other cannot loop forever.
      const depth = Number(args.context.vars?._tag_chain_depth ?? 0)
      if (depth < MAX_TAG_CHAIN_DEPTH) {
        await runAutomationsForTrigger({
          businessId,
          triggerType: 'tag_added',
          contactId: contact.id,
          context: {
            ...args.context,
            tag_id: cfg.tag_id,
            vars: { ...(args.context.vars ?? {}), _tag_chain_depth: depth + 1 },
          },
        })
      }
      return `tag "${(tag as { name: string }).name}" added`
    }

    case 'remove_tag': {
      const cfg = step.step_config as unknown as TagStepConfig
      const contact = await requireContact(args)
      if (!cfg.tag_id) throw new Error('remove_tag needs a tag')
      const { error } = await supabase
        .from('contact_tags')
        .delete()
        .eq('contact_id', contact.id)
        .eq('tag_id', cfg.tag_id)
      if (error) throw new Error(error.message)
      return 'tag removed'
    }

    case 'assign_conversation': {
      const cfg = step.step_config as unknown as AssignConversationStepConfig
      const contact = await requireContact(args)

      let assignee: string | null = null
      if (cfg.mode === 'specific') {
        if (!cfg.agent_id) throw new Error('assign_conversation needs an agent')
        assignee = cfg.agent_id
      } else if (cfg.mode === 'owner') {
        const { data: business } = await supabase
          .from('businesses')
          .select('user_id')
          .eq('id', businessId)
          .maybeSingle()
        assignee = (business as { user_id: string } | null)?.user_id ?? null
        if (!assignee) throw new Error('Could not resolve the business owner')
      }

      const { error } = await supabase
        .from('contacts')
        .update({ assigned_to: assignee })
        .eq('id', contact.id)
        .eq('business_id', businessId)
      if (error) throw new Error(error.message)

      if (assignee) {
        await runAutomationsForTrigger({
          businessId,
          triggerType: 'conversation_assigned',
          contactId: contact.id,
          context: { ...args.context, agent_id: assignee },
        })
      }
      return assignee ? 'conversation assigned' : 'conversation unassigned'
    }

    case 'update_contact_field': {
      const cfg = step.step_config as unknown as UpdateContactFieldStepConfig
      const contact = await requireContact(args)
      const value = interpolate(cfg.value ?? '', args, contact)

      if (cfg.field?.startsWith('custom:')) {
        const fieldId = cfg.field.slice('custom:'.length)
        const { data: field } = await supabase
          .from('custom_fields')
          .select('id')
          .eq('id', fieldId)
          .eq('business_id', businessId)
          .maybeSingle()
        if (!field) throw new Error('Custom field not found')
        const { error } = await supabase
          .from('contact_custom_values')
          .upsert({ contact_id: contact.id, field_id: fieldId, value }, { onConflict: 'contact_id,field_id' })
        if (error) throw new Error(error.message)
        return 'custom field updated'
      }

      const writable = new Set(['name', 'email', 'company'])
      if (!writable.has(cfg.field)) throw new Error(`Field "${cfg.field}" is not writable from automations`)

      const { error } = await supabase
        .from('contacts')
        .update({ [cfg.field]: value })
        .eq('id', contact.id)
        .eq('business_id', businessId)
      if (error) throw new Error(error.message)
      return `${cfg.field} updated`
    }

    case 'update_lead_status': {
      const cfg = step.step_config as unknown as UpdateLeadStatusStepConfig
      const contact = await requireContact(args)

      // Contacts link to leads either directly or by phone number (the
      // webhook's ensureLead path creates the lead before the link exists).
      let leadId = contact.lead_id
      if (!leadId) {
        const { data: lead } = await supabase
          .from('leads')
          .select('id')
          .eq('business_id', businessId)
          .eq('phone', contact.phone_number)
          .limit(1)
          .maybeSingle()
        leadId = (lead as { id: string } | null)?.id ?? null
        if (leadId) await supabase.from('contacts').update({ lead_id: leadId }).eq('id', contact.id)
      }
      if (!leadId) throw new Error('No CRM lead linked to this contact')

      const { error } = await supabase
        .from('leads')
        .update({ status: cfg.status })
        .eq('id', leadId)
        .eq('business_id', businessId)
      if (error) throw new Error(error.message)
      return `lead marked ${cfg.status}`
    }

    case 'set_conversation_status': {
      const cfg = step.step_config as unknown as SetConversationStatusStepConfig
      const contact = await requireContact(args)
      const { error } = await supabase
        .from('contacts')
        .update({ status: cfg.status })
        .eq('id', contact.id)
        .eq('business_id', businessId)
      if (error) throw new Error(error.message)
      return `conversation marked ${cfg.status}`
    }

    case 'pause_ai': {
      const contact = await requireContact(args)
      await setBotStatus(contact.id, 'paused')
      await disableAutoReply(contact.id)
      return 'AI paused on this conversation'
    }

    case 'resume_ai': {
      const contact = await requireContact(args)
      await setBotStatus(contact.id, 'active')
      await enableAutoReply(contact.id)
      return 'AI resumed on this conversation'
    }

    case 'notify_team': {
      const cfg = step.step_config as unknown as NotifyTeamStepConfig
      // Load the contact when there is one so {{contact.*}} resolves — the
      // step itself does not require a contact, hence the soft lookup.
      const contact = args.contactId ? await loadContact(args.contactId, businessId) : null
      const title = interpolate(cfg.title || 'Automation alert', args, contact)
      const description = interpolate(cfg.description || '', args, contact)
      const { error } = await supabase.from('notifications').insert({
        business_id: businessId,
        type: 'automation',
        title: title.slice(0, 160),
        description: description ? description.slice(0, 500) : null,
        ref_id: args.contactId,
      })
      if (error) throw new Error(error.message)
      return 'team notified'
    }

    case 'send_webhook': {
      const cfg = step.step_config as unknown as SendWebhookStepConfig
      if (!cfg.url) throw new Error('send_webhook needs a URL')
      if (!isSafeWebhookUrl(cfg.url)) throw new Error('Webhook destination is not allowed')

      const contact = args.contactId ? await loadContact(args.contactId, businessId) : null
      const body = cfg.body_template
        ? interpolate(cfg.body_template, args, contact)
        : JSON.stringify({
            automation: { id: args.automation.id, name: args.automation.name },
            trigger: args.triggerEvent,
            contact: contact
              ? { id: contact.id, name: contact.name, phone_number: contact.phone_number }
              : null,
            message_text: args.context.message_text ?? null,
          })

      const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(cfg.headers ?? {}) },
        body,
        // Never follow redirects: a public URL could bounce to an internal
        // address and defeat the guard above.
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok && res.status !== 0) throw new Error(`Webhook returned ${res.status}`)
      return `webhook responded ${res.status}`
    }

    default:
      throw new Error(`Unknown step type: ${step.step_type}`)
  }
}

/* ------------------------------------------------------------------ */
/* Wait-step resumption                                                */
/* ------------------------------------------------------------------ */

export interface PendingExecutionRow {
  id: string
  automation_id: string
  business_id: string
  contact_id: string | null
  log_id: string | null
  parent_step_id: string | null
  branch: 'yes' | 'no' | null
  next_step_position: number
  context: AutomationContext | null
}

export async function resumePendingExecution(pending: PendingExecutionRow): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  const { data } = await supabase
    .from('automations')
    .select('*')
    .eq('id', pending.automation_id)
    .maybeSingle()

  const automation = data as Automation | null
  if (!automation) {
    await markPending(pending.id, 'failed')
    return
  }

  try {
    await executeStepsFrom({
      automation,
      contactId: pending.contact_id,
      context: pending.context ?? {},
      parentStepId: pending.parent_step_id,
      branch: pending.branch,
      startPosition: pending.next_step_position,
      logId: pending.log_id,
      triggerEvent: 'resumed_wait',
      flags: { sentMessage: false },
    })
    await markPending(pending.id, 'done')
  } catch (err) {
    console.error('[automations] resume failed:', err)
    await markPending(pending.id, 'failed')
  }
}

async function markPending(id: string, status: 'done' | 'failed') {
  const supabase = createServiceClient()
  if (!supabase) return
  await supabase.from('automation_pending_executions').update({ status }).eq('id', id)
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function loadContact(contactId: string, businessId: string): Promise<StoredContact | null> {
  const supabase = createServiceClient()
  if (!supabase) return null
  const { data } = await supabase
    .from('contacts')
    .select('*')
    .eq('id', contactId)
    .eq('business_id', businessId)
    .maybeSingle()
  return (data as StoredContact) || null
}

async function requireContact(args: ExecuteArgs): Promise<StoredContact> {
  if (!args.contactId) throw new Error('This step needs a contact, but the trigger provided none')
  const contact = await loadContact(args.contactId, args.automation.business_id)
  if (!contact) throw new Error('Contact no longer exists')
  return contact
}

async function evaluateCondition(cfg: ConditionStepConfig, args: ExecuteArgs): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase) return false
  const businessId = args.automation.business_id

  switch (cfg.subject) {
    case 'tag_presence': {
      if (!args.contactId || !cfg.operand) return false
      const { count } = await supabase
        .from('contact_tags')
        .select('tag_id', { count: 'exact', head: true })
        .eq('contact_id', args.contactId)
        .eq('tag_id', cfg.operand)
      return (count ?? 0) > 0
    }

    case 'contact_field': {
      if (!args.contactId || !cfg.operand) return false
      const contact = await loadContact(args.contactId, businessId)
      if (!contact) return false
      const actual = (contact as unknown as Record<string, unknown>)[cfg.operand]
      const expected = cfg.value ?? ''
      if (!expected) return actual != null && String(actual).trim() !== ''
      return String(actual ?? '').toLowerCase() === String(expected).toLowerCase()
    }

    case 'conversation_status': {
      if (!args.contactId) return false
      const contact = await loadContact(args.contactId, businessId)
      return contact?.status === (cfg.value ?? 'open')
    }

    case 'message_content': {
      const text = String(args.context.message_text ?? '').toLowerCase()
      return text.includes(String(cfg.value ?? '').toLowerCase())
    }

    case 'time_of_day': {
      // operand is "HH:mm-HH:mm"; windows may wrap past midnight.
      const [from, to] = String(cfg.operand ?? '').split('-')
      if (!from || !to) return false
      const parse = (s: string) => {
        const [h, m] = s.split(':').map(Number)
        return (h || 0) * 60 + (m || 0)
      }
      const now = new Date()
      const mins = now.getHours() * 60 + now.getMinutes()
      const start = parse(from)
      const end = parse(to)
      return start <= end ? mins >= start && mins < end : mins >= start || mins < end
    }

    default:
      return false
  }
}

function waitMs(cfg: WaitStepConfig): number {
  const unit = cfg.unit === 'days' ? 86_400_000 : cfg.unit === 'hours' ? 3_600_000 : 60_000
  return Math.max(60_000, (Number(cfg.amount) || 1) * unit)
}

/**
 * `{{ contact.name }}`, `{{ message.text }}`, `{{ vars.foo }}`.
 * Unknown placeholders collapse to an empty string rather than leaking
 * the raw handlebars into a customer-facing message.
 */
function interpolate(template: string, args: ExecuteArgs, contact: StoredContact | null): string {
  return String(template).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, key: string) => {
    const [namespace, prop] = String(key).split('.')
    if (namespace === 'message' && prop === 'text') return String(args.context.message_text ?? '')
    if (namespace === 'contact' && contact) {
      if (prop === 'name') return contact.name || 'there'
      if (prop === 'phone') return contact.phone_number || ''
      if (prop === 'email') return contact.email || ''
      if (prop === 'company') return contact.company || ''
    }
    if (namespace === 'automation' && prop === 'name') return args.automation.name
    if (namespace === 'vars' && prop) return String(args.context.vars?.[prop] ?? '')
    return ''
  })
}

/**
 * SSRF guard for send_webhook: the URL is user-supplied and the request is
 * made by our server, so refuse anything pointing at a private, loopback,
 * link-local or otherwise reserved address.
 */
export function isSafeWebhookUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false

  const host = url.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false
  if (host === '0.0.0.0' || host === '::1' || host === '[::1]') return false

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ipv4) {
    const [a, b] = ipv4.slice(1).map(Number)
    if (a === 10 || a === 127 || a === 0) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 169 && b === 254) return false // link-local / cloud metadata
    if (a === 100 && b >= 64 && b <= 127) return false // CGNAT
    if (a >= 224) return false
  }
  return true
}

async function appendResults(
  logId: string | null,
  items: AutomationLogStepResult[],
  status: 'success' | 'partial' | 'failed' | null,
  errorMessage: string | null
) {
  if (!logId || items.length === 0) return
  const supabase = createServiceClient()
  if (!supabase) return

  const { data: existing } = await supabase
    .from('automation_logs')
    .select('steps_executed')
    .eq('id', logId)
    .maybeSingle()

  const merged = [
    ...(((existing as { steps_executed?: AutomationLogStepResult[] } | null)?.steps_executed) ?? []),
    ...items,
  ]

  const update: Record<string, unknown> = { steps_executed: merged }
  if (status !== null) update.status = status
  if (errorMessage) update.error_message = errorMessage

  await supabase.from('automation_logs').update(update).eq('id', logId)
}

async function finalizeLog(
  logId: string | null,
  status: 'success' | 'partial' | 'failed',
  errorMessage: string | null
) {
  if (!logId) return
  const supabase = createServiceClient()
  if (!supabase) return
  await supabase
    .from('automation_logs')
    .update({ status, ...(errorMessage ? { error_message: errorMessage } : {}) })
    .eq('id', logId)
}
