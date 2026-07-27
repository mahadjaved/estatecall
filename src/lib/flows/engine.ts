/**
 * Flow runner.
 *
 * `dispatchInboundToFlows` is called by the WhatsApp webhook for every inbound
 * message. It decides whether the message belongs to a conversation that's
 * already inside a flow (advance it) or matches the entry trigger of an active
 * flow (start a new run), and tells the webhook whether it handled the message
 * so the AI auto-reply doesn't also fire.
 *
 * Model: the runner walks a DB-stored node graph, suspending only at nodes
 * that need customer input. Each reply or button tap wakes it back up.
 *
 * Separation of concerns:
 *   - Pure decision logic (matching, branching, interpolation) — here, and
 *     exported so it's unit-testable without a DB.
 *   - Meta API calls — `@/lib/whatsapp/graph` via `sendNodeMessage`.
 *   - Fallback policy resolution — `./fallback`.
 *
 * Concurrency:
 *   - Meta retries webhooks, so advancing is idempotent on `meta_message_id`
 *     (recorded as a `reply_received` event).
 *   - Advancing UPDATEs with a `current_node_key` precondition, so two
 *     simultaneous taps collide at the DB and the second becomes a no-op.
 *   - `idx_flow_one_active_run_per_contact` stops two runs starting at once.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import { getConfigByBusinessId } from '@/lib/whatsapp/config'
import {
  sendInteractiveButtons,
  sendInteractiveList,
  sendMediaMessage,
  sendTextMessage,
} from '@/lib/whatsapp/graph'
import { recordMessage, setBotStatus, markConversationPending } from '@/lib/whatsapp/store'
import { resolveFallbackPolicy, decideFallback } from './fallback'
import {
  DEFAULT_FALLBACK_POLICY,
  isAutoAdvancing,
  isSuspending,
  isTerminal,
  type CollectInputNodeConfig,
  type ConditionNodeConfig,
  type DelayNodeConfig,
  type DispatchResult,
  type EndNodeConfig,
  type FlowEventType,
  type FlowNodeRow,
  type FlowRow,
  type FlowRunRow,
  type HandoffNodeConfig,
  type KeywordTriggerConfig,
  type ParsedInbound,
  type SendButtonsNodeConfig,
  type SendListNodeConfig,
  type SendMediaNodeConfig,
  type SendMessageNodeConfig,
  type SetTagNodeConfig,
} from './types'

/** Hard stop on auto-advance chains so a cyclic flow can't spin forever. */
const MAX_STEPS_PER_DISPATCH = 25

/* ================================================================== */
/* Pure helpers                                                        */
/* ================================================================== */

/** Resolve which node a tapped button/row leads to, or null if unmatched. */
export function matchReplyId(node: FlowNodeRow, replyId: string): string | null {
  if (node.node_type === 'send_buttons') {
    const cfg = node.config as unknown as SendButtonsNodeConfig
    return cfg.buttons?.find((b) => b.reply_id === replyId)?.next_node_key ?? null
  }
  if (node.node_type === 'send_list') {
    const cfg = node.config as unknown as SendListNodeConfig
    for (const section of cfg.sections ?? []) {
      const hit = section.rows?.find((r) => r.reply_id === replyId)
      if (hit) return hit.next_node_key
    }
  }
  return null
}

/**
 * Fallback matching for interactive prompts: some clients send the button
 * *title* as plain text rather than a structured reply. Matching on title
 * keeps those replies working instead of firing a needless reprompt.
 */
export function matchReplyText(node: FlowNodeRow, text: string): string | null {
  const needle = text.trim().toLowerCase()
  if (!needle) return null

  if (node.node_type === 'send_buttons') {
    const cfg = node.config as unknown as SendButtonsNodeConfig
    return cfg.buttons?.find((b) => b.title.trim().toLowerCase() === needle)?.next_node_key ?? null
  }
  if (node.node_type === 'send_list') {
    const cfg = node.config as unknown as SendListNodeConfig
    for (const section of cfg.sections ?? []) {
      const hit = section.rows?.find((r) => r.title.trim().toLowerCase() === needle)
      if (hit) return hit.next_node_key
    }
  }
  return null
}

/** Case-insensitive keyword trigger matching. */
export function matchesKeywordTrigger(text: string, cfg: KeywordTriggerConfig): boolean {
  if (!text || !cfg?.keywords?.length) return false
  const matchType = cfg.match_type ?? 'contains'
  const haystack = cfg.case_sensitive ? text : text.toLowerCase()

  for (const raw of cfg.keywords) {
    if (!raw) continue
    const needle = cfg.case_sensitive ? raw : raw.toLowerCase()
    if (matchType === 'exact' ? haystack.trim() === needle.trim() : haystack.includes(needle)) {
      return true
    }
  }
  return false
}

/** Validate a collected reply against the node's declared shape. */
export function validateInput(value: string, kind: CollectInputNodeConfig['validation']): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  switch (kind) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)
    case 'phone':
      return trimmed.replace(/\D/g, '').length >= 7
    case 'number':
      return Number.isFinite(Number(trimmed.replace(/[, ]/g, '')))
    default:
      return true
  }
}

/**
 * Interpolate `{{vars.x}}` and `{{contact.y}}` placeholders.
 * Unknown keys collapse to an empty string rather than leaking the template.
 */
export function interpolate(
  template: string,
  context: { vars: Record<string, unknown>; contact?: Record<string, unknown> }
): string {
  return (template || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, path: string) => {
    const [scope, ...rest] = path.split('.')
    const key = rest.join('.')
    if (scope === 'vars') return String(context.vars?.[key] ?? '')
    if (scope === 'contact') return String(context.contact?.[key] ?? '')
    return ''
  })
}

/** Evaluate a condition node's predicate. Pure — the caller resolves subjects. */
export function evaluateCondition(
  operator: ConditionNodeConfig['operator'],
  subjectValue: string | undefined,
  configValue: string | undefined
): boolean {
  switch (operator) {
    case 'present':
      return subjectValue !== undefined && subjectValue !== ''
    case 'absent':
      return subjectValue === undefined || subjectValue === ''
    case 'equals':
      return (subjectValue ?? '').trim().toLowerCase() === (configValue ?? '').trim().toLowerCase()
    case 'contains':
      return (subjectValue ?? '').toLowerCase().includes((configValue ?? '').toLowerCase())
    case 'gt':
      return Number(subjectValue) > Number(configValue)
    case 'lt':
      return Number(subjectValue) < Number(configValue)
    default:
      return false
  }
}

/** All node keys a node can lead to — used by the validator and graph view. */
export function getNextKeys(node: FlowNodeRow): string[] {
  const cfg = node.config as any
  switch (node.node_type) {
    case 'start':
    case 'send_message':
    case 'send_media':
    case 'collect_input':
    case 'set_tag':
    case 'delay':
      return cfg?.next_node_key ? [String(cfg.next_node_key)] : []
    case 'condition':
      return [cfg?.true_node_key, cfg?.false_node_key].filter(Boolean).map(String)
    case 'send_buttons':
      return (Array.isArray(cfg?.buttons) ? cfg.buttons : []).map((b: any) => b?.next_node_key).filter(Boolean).map(String)
    case 'send_list':
      return (Array.isArray(cfg?.sections) ? cfg.sections : [])
        .flatMap((s: any) => (Array.isArray(s?.rows) ? s.rows : []))
        .map((r: any) => r?.next_node_key)
        .filter(Boolean)
        .map(String)
    default:
      return []
  }
}

/* ================================================================== */
/* DB helpers                                                          */
/* ================================================================== */

type Db = NonNullable<ReturnType<typeof createServiceClient>>

async function logEvent(
  db: Db,
  runId: string,
  eventType: FlowEventType,
  nodeKey: string | null,
  payload: Record<string, unknown> = {}
) {
  const { error } = await db.from('flow_run_events').insert({
    flow_run_id: runId,
    event_type: eventType,
    node_key: nodeKey,
    payload,
  })
  // Never fatal: losing an audit row must not break the conversation.
  if (error) console.error('[flows] logEvent failed:', error.message)
}

async function loadNodes(db: Db, flowId: string): Promise<Map<string, FlowNodeRow>> {
  const { data, error } = await db.from('flow_nodes').select('*').eq('flow_id', flowId)
  if (error) {
    console.error('[flows] loadNodes failed:', error.message)
    return new Map()
  }
  const map = new Map<string, FlowNodeRow>()
  for (const row of (data || []) as FlowNodeRow[]) map.set(row.node_key, row)
  return map
}

async function loadActiveRun(db: Db, businessId: string, contactId: string): Promise<FlowRunRow | null> {
  // `.limit(1)` rather than `.maybeSingle()`: the partial unique index makes
  // duplicates impossible by design, but if one ever slipped through,
  // maybeSingle would throw and kill dispatch for this contact entirely.
  const { data } = await db
    .from('flow_runs')
    .select('*')
    .eq('business_id', businessId)
    .eq('contact_id', contactId)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)

  return ((data || []) as FlowRunRow[])[0] ?? null
}

/** Meta retries webhooks; refuse to advance twice for the same message id. */
async function isDuplicate(db: Db, businessId: string, contactId: string, metaMessageId: string): Promise<boolean> {
  if (!metaMessageId) return false

  const { data: runs } = await db
    .from('flow_runs')
    .select('id')
    .eq('business_id', businessId)
    .eq('contact_id', contactId)

  const ids = ((runs || []) as { id: string }[]).map((r) => r.id)
  if (ids.length === 0) return false

  const { count } = await db
    .from('flow_run_events')
    .select('id', { count: 'exact', head: true })
    .in('flow_run_id', ids)
    .eq('event_type', 'reply_received')
    .filter('payload->>meta_message_id', 'eq', metaMessageId)

  return (count ?? 0) > 0
}

async function findEntryFlow(
  db: Db,
  businessId: string,
  message: ParsedInbound,
  isFirstInbound: boolean
): Promise<FlowRow | null> {
  // Interactive taps are replies to an existing prompt — they never start a
  // brand-new flow.
  if (message.kind !== 'text') return null

  const { data } = await db
    .from('flows')
    .select('*')
    .eq('business_id', businessId)
    .eq('status', 'active')
    .order('created_at', { ascending: true })

  for (const flow of (data || []) as FlowRow[]) {
    if (flow.trigger_type === 'keyword') {
      if (matchesKeywordTrigger(message.text, (flow.trigger_config || {}) as KeywordTriggerConfig)) return flow
    } else if (flow.trigger_type === 'first_inbound_message' && isFirstInbound) {
      return flow
    }
    // 'manual' flows are started explicitly from the dashboard.
  }
  return null
}

/* ================================================================== */
/* Sending                                                             */
/* ================================================================== */

interface SendContext {
  businessId: string
  contactId: string
  phone: string
  vars: Record<string, unknown>
  contact: Record<string, unknown>
}

/**
 * Render and send whatever a node emits, mirroring it into the transcript so
 * the dashboard inbox shows exactly what the customer saw.
 */
async function sendNodeMessage(node: FlowNodeRow, ctx: SendContext): Promise<{ ok: boolean; waMessageId: string | null }> {
  const config = await getConfigByBusinessId(ctx.businessId)
  if (!config?.phone_number_id || !config.access_token) {
    console.warn('[flows] cannot send — WhatsApp is not connected')
    return { ok: false, waMessageId: null }
  }
  const creds = { phoneNumberId: config.phone_number_id, accessToken: config.access_token }
  const render = (text: string) => interpolate(text, { vars: ctx.vars, contact: ctx.contact })

  const persist = (content: string, type: string, mediaUrl: string | null, waId: string | null, ok: boolean, error: string | null) =>
    recordMessage({
      contactId: ctx.contactId,
      businessId: ctx.businessId,
      sender: 'bot',
      content,
      messageType: type,
      mediaUrl,
      waMessageId: waId,
      status: ok ? 'sent' : 'failed',
      errorMessage: error,
    })

  if (node.node_type === 'send_message' || node.node_type === 'collect_input' || node.node_type === 'handoff' || node.node_type === 'end') {
    const cfg = node.config as any
    const raw = cfg.text ?? cfg.prompt ?? cfg.message ?? ''
    if (!raw) return { ok: true, waMessageId: null }

    const text = render(String(raw))
    const res = await sendTextMessage(creds, ctx.phone, text)
    const waId = res.data?.messages?.[0]?.id || null
    await persist(text, 'text', null, waId, res.ok, res.ok ? null : res.error)
    return { ok: res.ok, waMessageId: waId }
  }

  if (node.node_type === 'send_buttons') {
    const cfg = node.config as unknown as SendButtonsNodeConfig
    const body = render(cfg.text)
    const res = await sendInteractiveButtons(creds, ctx.phone, {
      bodyText: body,
      headerText: cfg.header_text ? render(cfg.header_text) : undefined,
      footerText: cfg.footer_text ? render(cfg.footer_text) : undefined,
      buttons: (cfg.buttons || []).map((b) => ({ id: b.reply_id, title: b.title })),
    })
    const waId = res.data?.messages?.[0]?.id || null
    // Persist with the options appended so the inbox transcript is legible.
    const transcript = `${body}\n\n${(cfg.buttons || []).map((b) => `[${b.title}]`).join(' ')}`
    await persist(transcript, 'interactive', null, waId, res.ok, res.ok ? null : res.error)
    return { ok: res.ok, waMessageId: waId }
  }

  if (node.node_type === 'send_list') {
    const cfg = node.config as unknown as SendListNodeConfig
    const body = render(cfg.text)
    const res = await sendInteractiveList(creds, ctx.phone, {
      bodyText: body,
      buttonLabel: cfg.button_label,
      headerText: cfg.header_text ? render(cfg.header_text) : undefined,
      footerText: cfg.footer_text ? render(cfg.footer_text) : undefined,
      sections: (cfg.sections || []).map((s) => ({
        title: s.title,
        rows: (s.rows || []).map((r) => ({ id: r.reply_id, title: r.title, description: r.description })),
      })),
    })
    const waId = res.data?.messages?.[0]?.id || null
    const rows = (cfg.sections || []).flatMap((s) => s.rows || [])
    const transcript = `${body}\n\n${rows.map((r) => `• ${r.title}`).join('\n')}`
    await persist(transcript, 'interactive', null, waId, res.ok, res.ok ? null : res.error)
    return { ok: res.ok, waMessageId: waId }
  }

  if (node.node_type === 'send_media') {
    const cfg = node.config as unknown as SendMediaNodeConfig
    if (!cfg.media_url) return { ok: true, waMessageId: null }

    const caption = cfg.caption ? render(cfg.caption) : undefined
    const res = await sendMediaMessage(creds, ctx.phone, {
      type: cfg.media_type,
      url: cfg.media_url,
      caption,
      filename: cfg.filename,
    })
    const waId = res.data?.messages?.[0]?.id || null
    await persist(caption || `[${cfg.media_type}]`, cfg.media_type, cfg.media_url, waId, res.ok, res.ok ? null : res.error)
    return { ok: res.ok, waMessageId: waId }
  }

  return { ok: true, waMessageId: null }
}

/* ================================================================== */
/* Tags & contact fields                                               */
/* ================================================================== */

async function applyTag(db: Db, businessId: string, contactId: string, tag: string, action: 'add' | 'remove') {
  try {
    const { data: existing } = await db
      .from('tags')
      .select('id')
      .eq('business_id', businessId)
      .ilike('name', tag)
      .limit(1)
      .maybeSingle()

    let tagId = (existing as { id: string } | null)?.id

    if (!tagId) {
      if (action === 'remove') return
      const { data: created } = await db
        .from('tags')
        .insert({ business_id: businessId, name: tag, color: '#00a884' })
        .select('id')
        .single()
      tagId = (created as { id: string } | null)?.id
    }
    if (!tagId) return

    if (action === 'add') {
      await db.from('contact_tags').upsert({ contact_id: contactId, tag_id: tagId }, { onConflict: 'contact_id,tag_id' })
    } else {
      await db.from('contact_tags').delete().eq('contact_id', contactId).eq('tag_id', tagId)
    }
  } catch (err) {
    // Tagging is enrichment, not the point of the flow — never break the run.
    console.error('[flows] applyTag failed:', err)
  }
}

async function resolveConditionSubject(
  db: Db,
  cfg: ConditionNodeConfig,
  run: FlowRunRow,
  contact: Record<string, unknown>
): Promise<string | undefined> {
  const subject = cfg.subject || 'variable'

  if (subject === 'variable') {
    const value = run.vars?.[cfg.variable_name]
    return value === undefined || value === null ? undefined : String(value)
  }

  if (subject === 'contact_field') {
    const value = contact?.[cfg.variable_name]
    return value === undefined || value === null ? undefined : String(value)
  }

  // subject === 'tag'
  const { data } = await db
    .from('contact_tags')
    .select('tags(name)')
    .eq('contact_id', run.contact_id as string)

  const names = ((data || []) as any[]).map((row) =>
    String((Array.isArray(row.tags) ? row.tags[0]?.name : row.tags?.name) || '').toLowerCase()
  )
  return names.includes((cfg.variable_name || '').toLowerCase()) ? cfg.variable_name : undefined
}

/* ================================================================== */
/* Run walking                                                         */
/* ================================================================== */

interface WalkContext {
  db: Db
  run: FlowRunRow
  flow: FlowRow
  nodes: Map<string, FlowNodeRow>
  phone: string
  contact: Record<string, unknown>
}

/**
 * Walk from `startKey` until the run suspends (needs input), terminates, or
 * hits the step ceiling. Returns the resulting run status.
 */
async function walkFrom(ctx: WalkContext, startKey: string | null): Promise<FlowRunRow['status']> {
  const { db, flow, nodes } = ctx
  let run = ctx.run
  let key: string | null = startKey
  let steps = 0

  while (key && steps < MAX_STEPS_PER_DISPATCH) {
    steps += 1

    const node = nodes.get(key)
    if (!node) {
      await logEvent(db, run.id, 'error', key, { message: `Node "${key}" not found` })
      await endRun(db, run, 'failed', `node_not_found:${key}`)
      return 'failed'
    }

    await logEvent(db, run.id, 'node_entered', node.node_key, { node_type: node.node_type })

    const sendCtx: SendContext = {
      businessId: run.business_id,
      contactId: run.contact_id as string,
      phone: ctx.phone,
      vars: run.vars || {},
      contact: ctx.contact,
    }

    /* ---------------------------------------------- terminal nodes */
    if (isTerminal(node.node_type)) {
      await sendNodeMessage(node, sendCtx)

      if (node.node_type === 'handoff') {
        const cfg = node.config as unknown as HandoffNodeConfig
        // Pause the bot so the AI auto-reply doesn't talk over the human.
        await setBotStatus(run.contact_id as string, 'paused')
        await markConversationPending(run.contact_id as string)
        await logEvent(db, run.id, 'handoff', node.node_key, { note: cfg.note ?? null })
        await endRun(db, run, 'handed_off', 'handoff_node')
        return 'handed_off'
      }

      const cfg = node.config as unknown as EndNodeConfig
      await logEvent(db, run.id, 'completed', node.node_key, { message: cfg.message ?? null })
      await endRun(db, run, 'completed', 'end_node')
      return 'completed'
    }

    /* ------------------------------------------- suspending nodes */
    if (isSuspending(node.node_type)) {
      const sent = await sendNodeMessage(node, sendCtx)
      await logEvent(db, run.id, 'message_sent', node.node_key, {
        node_type: node.node_type,
        wa_message_id: sent.waMessageId,
      })

      const { data: updated } = await db
        .from('flow_runs')
        .update({
          current_node_key: node.node_key,
          reprompt_count: 0,
          last_advanced_at: new Date().toISOString(),
        })
        .eq('id', run.id)
        .select('*')
        .single()

      if (updated) run = updated as FlowRunRow
      return 'active'
    }

    /* ------------------------------------------ auto-advance nodes */
    let nextKey: string | null = null

    if (node.node_type === 'start') {
      nextKey = String((node.config as any)?.next_node_key || '') || null
    } else if (node.node_type === 'send_message' || node.node_type === 'send_media') {
      const sent = await sendNodeMessage(node, sendCtx)
      await logEvent(db, run.id, 'message_sent', node.node_key, { wa_message_id: sent.waMessageId })
      nextKey = String((node.config as unknown as SendMessageNodeConfig).next_node_key || '') || null
    } else if (node.node_type === 'set_tag') {
      const cfg = node.config as unknown as SetTagNodeConfig
      await applyTag(db, run.business_id, run.contact_id as string, cfg.tag, cfg.action || 'add')
      nextKey = String(cfg.next_node_key || '') || null
    } else if (node.node_type === 'condition') {
      const cfg = node.config as unknown as ConditionNodeConfig
      const subjectValue = await resolveConditionSubject(db, cfg, run, ctx.contact)
      const result = evaluateCondition(cfg.operator, subjectValue, cfg.value)
      await logEvent(db, run.id, 'node_entered', node.node_key, { condition_result: result })
      nextKey = String((result ? cfg.true_node_key : cfg.false_node_key) || '') || null
    } else if (node.node_type === 'delay') {
      const cfg = node.config as unknown as DelayNodeConfig
      const minutes = Math.max(1, Number(cfg.minutes) || 1)
      const resumeAt = new Date(Date.now() + minutes * 60_000).toISOString()

      // Park the run; the cron sweep picks it up once resume_at passes.
      await db
        .from('flow_runs')
        .update({ current_node_key: node.node_key, resume_at: resumeAt, last_advanced_at: new Date().toISOString() })
        .eq('id', run.id)

      await logEvent(db, run.id, 'node_entered', node.node_key, { resume_at: resumeAt })
      return 'active'
    }

    if (!nextKey) {
      // A well-formed flow always ends at an `end`/`handoff`; falling off the
      // graph means the author left an edge blank. Complete rather than hang.
      await logEvent(db, run.id, 'completed', node.node_key, { reason: 'no_next_node' })
      await endRun(db, run, 'completed', 'no_next_node')
      return 'completed'
    }

    key = nextKey
  }

  if (steps >= MAX_STEPS_PER_DISPATCH) {
    await logEvent(db, run.id, 'error', key, { message: 'Step limit reached — possible loop' })
    await endRun(db, run, 'failed', 'step_limit')
    return 'failed'
  }

  return 'active'
}

async function endRun(db: Db, run: FlowRunRow, status: FlowRunRow['status'], reason: string) {
  await db
    .from('flow_runs')
    .update({ status, ended_at: new Date().toISOString(), end_reason: reason, resume_at: null })
    .eq('id', run.id)
}

/* ================================================================== */
/* Entry point                                                         */
/* ================================================================== */

export interface DispatchInput {
  businessId: string
  contactId: string
  phone: string
  message: ParsedInbound
  isFirstInbound: boolean
  botPaused: boolean
}

/**
 * Route an inbound message into the Flows system.
 *
 * Returns `handled: true` when a flow consumed the message, which tells the
 * webhook to skip the AI auto-reply for this turn.
 */
export async function dispatchInboundToFlows(input: DispatchInput): Promise<DispatchResult> {
  const db = createServiceClient()
  if (!db) return { handled: false, reason: 'not_configured' }

  // An agent who paused the bot has taken the conversation over manually.
  if (input.botPaused) return { handled: false, reason: 'bot_paused' }

  try {
    if (input.message.metaMessageId && (await isDuplicate(db, input.businessId, input.contactId, input.message.metaMessageId))) {
      return { handled: true, reason: 'duplicate' }
    }

    const { data: contactRow } = await db
      .from('contacts')
      .select('id, name, email, phone_number, company')
      .eq('id', input.contactId)
      .maybeSingle()
    const contact = (contactRow || {}) as Record<string, unknown>

    const activeRun = await loadActiveRun(db, input.businessId, input.contactId)

    if (activeRun) {
      return await advanceRun(db, activeRun, input, contact)
    }

    const flow = await findEntryFlow(db, input.businessId, input.message, input.isFirstInbound)
    if (!flow) return { handled: false, reason: 'no_match' }

    return await startRun(db, flow, input, contact)
  } catch (err) {
    console.error('[flows] dispatch failed:', err)
    return { handled: false, reason: 'error' }
  }
}

async function startRun(
  db: Db,
  flow: FlowRow,
  input: DispatchInput,
  contact: Record<string, unknown>
): Promise<DispatchResult> {
  const entryKey = flow.entry_node_id
  if (!entryKey) return { handled: false, reason: 'no_match' }

  const { data: created, error } = await db
    .from('flow_runs')
    .insert({
      flow_id: flow.id,
      business_id: input.businessId,
      contact_id: input.contactId,
      status: 'active',
      current_node_key: null,
      vars: {},
    })
    .select('*')
    .single()

  if (error || !created) {
    // 23505 = the partial unique index fired: another webhook delivery already
    // started a run for this contact. Yield to it rather than double-sending.
    if ((error as any)?.code === '23505') return { handled: true, reason: 'duplicate' }
    console.error('[flows] could not start run:', error?.message)
    return { handled: false, reason: 'error' }
  }

  const run = created as FlowRunRow
  await logEvent(db, run.id, 'started', entryKey, {
    trigger_type: flow.trigger_type,
    meta_message_id: input.message.metaMessageId,
  })
  // Recorded up front so a Meta retry of this same message is a no-op.
  await logEvent(db, run.id, 'reply_received', null, { meta_message_id: input.message.metaMessageId })

  const nodes = await loadNodes(db, flow.id)
  await walkFrom({ db, run, flow, nodes, phone: input.phone, contact }, entryKey)

  await db.rpc('increment_flow_execution_count', { p_flow_id: flow.id }).then(
    () => undefined,
    // The RPC is an optimisation; a missing migration must not break the run.
    () => undefined
  )

  return { handled: true, reason: 'started', flowId: flow.id, runId: run.id }
}

async function advanceRun(
  db: Db,
  run: FlowRunRow,
  input: DispatchInput,
  contact: Record<string, unknown>
): Promise<DispatchResult> {
  const { data: flowRow } = await db.from('flows').select('*').eq('id', run.flow_id).maybeSingle()
  const flow = flowRow as FlowRow | null
  if (!flow) {
    await endRun(db, run, 'failed', 'flow_deleted')
    return { handled: false, reason: 'error' }
  }

  await logEvent(db, run.id, 'reply_received', run.current_node_key, {
    meta_message_id: input.message.metaMessageId,
    text: input.message.text,
    reply_id: input.message.replyId ?? null,
  })

  const nodes = await loadNodes(db, flow.id)
  const currentKey = run.current_node_key
  const current = currentKey ? nodes.get(currentKey) : null

  if (!current) {
    await endRun(db, run, 'failed', 'current_node_missing')
    return { handled: false, reason: 'error' }
  }

  const walkCtx: WalkContext = { db, run, flow, nodes, phone: input.phone, contact }

  /* --------------------------------------------- collect_input */
  if (current.node_type === 'collect_input') {
    const cfg = current.config as unknown as CollectInputNodeConfig
    const value = input.message.text.trim()

    if (!validateInput(value, cfg.validation)) {
      return await handleFallback(walkCtx, input, current, `That doesn't look like a valid ${cfg.validation}. Please try again.`)
    }

    const vars = { ...(run.vars || {}), [cfg.variable_name]: value }
    const { data: updated } = await db
      .from('flow_runs')
      .update({ vars, reprompt_count: 0, last_advanced_at: new Date().toISOString() })
      .eq('id', run.id)
      .eq('current_node_key', currentKey) // optimistic lock against double taps
      .select('*')
      .single()

    if (!updated) return { handled: true, reason: 'duplicate' }

    walkCtx.run = updated as FlowRunRow
    await walkFrom(walkCtx, String(cfg.next_node_key || '') || null)
    return { handled: true, reason: 'advanced', flowId: flow.id, runId: run.id }
  }

  /* ------------------------------------ send_buttons / send_list */
  let nextKey: string | null = null
  if (input.message.replyId) nextKey = matchReplyId(current, input.message.replyId)
  if (!nextKey) nextKey = matchReplyText(current, input.message.text)

  if (!nextKey) {
    return await handleFallback(walkCtx, input, current)
  }

  const { data: locked } = await db
    .from('flow_runs')
    .update({ reprompt_count: 0, last_advanced_at: new Date().toISOString() })
    .eq('id', run.id)
    .eq('current_node_key', currentKey)
    .select('*')
    .single()

  if (!locked) return { handled: true, reason: 'duplicate' }

  walkCtx.run = locked as FlowRunRow
  await walkFrom(walkCtx, nextKey)
  return { handled: true, reason: 'advanced', flowId: flow.id, runId: run.id }
}

/**
 * The customer said something the current node can't route. Apply the flow's
 * fallback policy: re-ask, hand off to a human, or end the run.
 */
async function handleFallback(
  ctx: WalkContext,
  input: DispatchInput,
  node: FlowNodeRow,
  customMessage?: string
): Promise<DispatchResult> {
  const { db, run, flow } = ctx
  const policy = resolveFallbackPolicy(flow.fallback_policy, DEFAULT_FALLBACK_POLICY)
  const decision = decideFallback(policy, run.reprompt_count)

  await logEvent(db, run.id, 'fallback_fired', node.node_key, {
    decision: decision.action,
    reprompt_count: run.reprompt_count,
  })

  const sendCtx: SendContext = {
    businessId: run.business_id,
    contactId: run.contact_id as string,
    phone: ctx.phone,
    vars: run.vars || {},
    contact: ctx.contact,
  }

  if (decision.action === 'reprompt') {
    const config = await getConfigByBusinessId(run.business_id)
    if (config?.phone_number_id && config.access_token && customMessage) {
      const res = await sendTextMessage(
        { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
        ctx.phone,
        customMessage
      )
      await recordMessage({
        contactId: run.contact_id as string,
        businessId: run.business_id,
        sender: 'bot',
        content: customMessage,
        waMessageId: res.data?.messages?.[0]?.id || null,
        status: res.ok ? 'sent' : 'failed',
      })
    }

    // Re-send the same prompt so the customer sees the options again.
    await sendNodeMessage(node, sendCtx)
    await db
      .from('flow_runs')
      .update({ reprompt_count: run.reprompt_count + 1, last_advanced_at: new Date().toISOString() })
      .eq('id', run.id)

    return { handled: true, reason: 'advanced', flowId: flow.id, runId: run.id }
  }

  if (decision.action === 'handoff') {
    await setBotStatus(run.contact_id as string, 'paused')
    await markConversationPending(run.contact_id as string)
    await logEvent(db, run.id, 'handoff', node.node_key, { reason: 'fallback_exhausted' })
    await endRun(db, run, 'handed_off', 'fallback_handoff')
    return { handled: true, reason: 'advanced', flowId: flow.id, runId: run.id }
  }

  await logEvent(db, run.id, 'completed', node.node_key, { reason: 'fallback_end' })
  await endRun(db, run, 'completed', 'fallback_end')
  return { handled: true, reason: 'advanced', flowId: flow.id, runId: run.id }
}

/**
 * Resume delayed runs and time out abandoned ones.
 * Called by `GET /api/flows/cron`.
 */
export async function sweepFlowRuns(): Promise<{ resumed: number; timedOut: number }> {
  const db = createServiceClient()
  if (!db) return { resumed: 0, timedOut: 0 }

  let resumed = 0
  let timedOut = 0
  const now = new Date().toISOString()

  // 1. Resume delay nodes whose timer has elapsed.
  const { data: due } = await db
    .from('flow_runs')
    .select('*')
    .eq('status', 'active')
    .not('resume_at', 'is', null)
    .lte('resume_at', now)
    .limit(50)

  for (const row of (due || []) as FlowRunRow[]) {
    const { data: flowRow } = await db.from('flows').select('*').eq('id', row.flow_id).maybeSingle()
    const flow = flowRow as FlowRow | null
    if (!flow || !row.contact_id) continue

    const { data: contactRow } = await db
      .from('contacts')
      .select('id, name, email, phone_number, company')
      .eq('id', row.contact_id)
      .maybeSingle()
    const contact = (contactRow || {}) as Record<string, unknown>
    const phone = String(contact.phone_number || '')
    if (!phone) continue

    // Clear the timer first so a slow walk can't be picked up twice.
    await db.from('flow_runs').update({ resume_at: null }).eq('id', row.id)

    const nodes = await loadNodes(db, flow.id)
    const node = row.current_node_key ? nodes.get(row.current_node_key) : null
    const nextKey = node ? String((node.config as any)?.next_node_key || '') || null : null

    await walkFrom({ db, run: row, flow, nodes, phone, contact }, nextKey)
    resumed += 1
  }

  // 2. Time out runs that have been waiting past the flow's policy.
  const { data: stale } = await db
    .from('flow_runs')
    .select('*, flows(fallback_policy)')
    .eq('status', 'active')
    .is('resume_at', null)
    .limit(100)

  for (const row of (stale || []) as any[]) {
    const policy = resolveFallbackPolicy(row.flows?.fallback_policy, DEFAULT_FALLBACK_POLICY)
    const ageHours = (Date.now() - new Date(row.last_advanced_at).getTime()) / 3_600_000
    if (ageHours < policy.on_timeout_hours) continue

    await logEvent(db, row.id, 'timeout', row.current_node_key, { age_hours: Math.round(ageHours) })

    if (policy.on_exhaust === 'handoff' && row.contact_id) {
      await setBotStatus(row.contact_id, 'paused')
      await markConversationPending(row.contact_id)
      await endRun(db, row as FlowRunRow, 'handed_off', 'timeout_handoff')
    } else {
      await endRun(db, row as FlowRunRow, 'timed_out', 'timeout')
    }
    timedOut += 1
  }

  return { resumed, timedOut }
}
