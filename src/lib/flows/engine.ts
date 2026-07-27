/**
 * Flow runner.
 *
 * Ported from wacrm's `src/lib/flows/engine.ts`, with the node types
 * from their Automations engine (`wait`, `webhook`) folded in and
 * `create_deal` swapped for `create_ticket`.
 *
 * The runner walks a customer through a DB-stored node graph,
 * suspending only at nodes that need customer input or a timer. Each
 * tap, text reply, or cron tick wakes it back up.
 *
 * Entry points:
 *   - `dispatchInboundToFlows()`   — the WhatsApp webhook, per inbound
 *     message. Reports back whether it consumed the message so the
 *     webhook knows whether the AI auto-reply should also run.
 *   - `startFlowForContact()`      — manual runs, `new_contact`
 *     triggers, and scheduled fan-out.
 *   - `resumePendingRun()`         — the cron endpoint, for wait steps.
 *   - `sweepTimedOutRuns()`        — the cron endpoint, for stale runs.
 *
 * What lives where:
 *   - Pure decision logic (which button matched, where to advance,
 *     when to fall back) — here, exported for unit testing.
 *   - Meta API calls — `send.ts`.
 *   - Fallback policy resolution — `fallback.ts`.
 *   - Type definitions — `types.ts`.
 *
 * Concurrency model, unchanged from wacrm:
 *   - Idempotency on `wa_message_id`: the runner refuses to advance an
 *     active run twice for the same Meta message, protecting against
 *     Meta's webhook retries.
 *   - Optimistic UPDATE with a `current_node_key` precondition: two
 *     simultaneous taps collide at the DB layer and the second is a
 *     no-op.
 *   - Partial unique index `idx_one_active_flow_run_per_contact`: two
 *     simultaneous starts for one contact collide, the second INSERT
 *     raises 23505, and the runner exits reporting the message
 *     consumed.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { markConversationPending } from '@/lib/whatsapp/store'
import { decideFallback, resolveFallbackPolicy } from './fallback'
import {
  engineSendButtons,
  engineSendList,
  engineSendMedia,
  engineSendTemplate,
  engineSendText,
  findMessageIdByWaId,
} from './send'
import { isDeliverableUrl } from './ssrf'
import {
  type CollectInputNodeConfig,
  type ConditionNodeConfig,
  type CreateTicketNodeConfig,
  type DispatchInboundInput,
  type DispatchInboundResult,
  type FlowNodeRow,
  type FlowRow,
  type FlowRunEventType,
  type FlowRunRow,
  type KeywordTriggerConfig,
  type ParsedInbound,
  type SendButtonsNodeConfig,
  type SendListNodeConfig,
  type SendMediaNodeConfig,
  type SendMessageNodeConfig,
  type SendTemplateNodeConfig,
  type SetTagNodeConfig,
  type StartNodeConfig,
  type WaitNodeConfig,
  type WebhookNodeConfig,
} from './types'

type Db = SupabaseClient

/** Defensive cap on one synchronous advance pass — see advanceFromNodeKey. */
const MAX_ADVANCE_STEPS = 64

// ============================================================
// Pure helpers — exported so they can be exercised without a
// Supabase or Meta mock.
// ============================================================

/**
 * Given a node and the customer's reply_id, return the next node_key,
 * or null when no option matches.
 */
export function matchReplyId(
  node: { node_type: string; config: Record<string, unknown> },
  replyId: string
): string | null {
  if (node.node_type === 'send_buttons') {
    const cfg = node.config as unknown as SendButtonsNodeConfig
    const hit = cfg.buttons?.find((b) => b.reply_id === replyId)
    return hit?.next_node_key ?? null
  }
  if (node.node_type === 'send_list') {
    const cfg = node.config as unknown as SendListNodeConfig
    for (const section of cfg.sections ?? []) {
      const hit = section.rows?.find((r) => r.reply_id === replyId)
      if (hit) return hit.next_node_key
    }
    return null
  }
  return null
}

/** Case-insensitive contains/exact match against a keyword list. */
export function matchesKeywordTrigger(text: string, cfg: KeywordTriggerConfig): boolean {
  if (!text || !cfg?.keywords?.length) return false
  const matchType = cfg.match_type ?? 'contains'
  const haystack = cfg.case_sensitive ? text : text.toLowerCase()
  for (const raw of cfg.keywords) {
    if (!raw) continue
    const needle = cfg.case_sensitive ? raw : raw.toLowerCase()
    if (matchType === 'exact' ? haystack === needle : haystack.includes(needle)) return true
  }
  return false
}

/** Nodes that advance to their next node without waiting. */
export function isAutoAdvancing(nodeType: string): boolean {
  return (
    nodeType === 'start' ||
    nodeType === 'send_message' ||
    nodeType === 'send_media' ||
    nodeType === 'send_template' ||
    nodeType === 'condition' ||
    nodeType === 'set_tag' ||
    nodeType === 'webhook' ||
    nodeType === 'create_ticket'
  )
}

/** Nodes that send a prompt and suspend awaiting a customer reply. */
export function isSuspending(nodeType: string): boolean {
  return nodeType === 'send_buttons' || nodeType === 'send_list' || nodeType === 'collect_input'
}

/** Nodes that end the run. */
export function isTerminal(nodeType: string): boolean {
  return nodeType === 'handoff' || nodeType === 'end'
}

/**
 * Evaluate a condition node's predicate. Pure — the caller resolves
 * the subject value (which may need a DB read) and passes it in.
 */
export function evaluateConditionPredicate(args: {
  operator: ConditionNodeConfig['operator']
  /** `undefined` means the subject is absent. */
  subjectValue: string | undefined
  configValue: string | undefined
}): boolean {
  switch (args.operator) {
    case 'present':
      return args.subjectValue !== undefined && args.subjectValue !== ''
    case 'absent':
      return args.subjectValue === undefined || args.subjectValue === ''
    case 'equals':
      if (args.subjectValue === undefined) return false
      return args.subjectValue.toLowerCase() === (args.configValue ?? '').toLowerCase()
    case 'contains':
      if (args.subjectValue === undefined) return false
      return args.subjectValue.toLowerCase().includes((args.configValue ?? '').toLowerCase())
    default:
      return false
  }
}

/**
 * `{{vars.foo}}` and `{{message.text}}` interpolation, so a captured
 * name can appear in the next prompt. Missing values render as the
 * empty string — same behaviour as wacrm.
 */
export function interpolateVars(template: string, vars: Record<string, unknown>): string {
  if (!template) return ''
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, raw) => {
    const [ns, prop] = String(raw).split('.')
    if (ns === 'vars' && prop) {
      const v = vars[prop]
      return v === undefined || v === null ? '' : String(v)
    }
    if (ns === 'message' && prop === 'text') {
      const v = vars._last_message_text
      return v === undefined || v === null ? '' : String(v)
    }
    return ''
  })
}

/** Validate a collect_input capture against the node's rule. */
export function validateCapturedInput(value: string, cfg: CollectInputNodeConfig): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  switch (cfg.validation) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)
    case 'phone':
      return /^\+?[\d\s()-]{6,20}$/.test(trimmed)
    case 'number':
      return Number.isFinite(Number(trimmed))
    case 'regex': {
      if (!cfg.regex) return true
      try {
        return new RegExp(cfg.regex).test(trimmed)
      } catch {
        // A malformed author-supplied pattern must not strand the
        // customer — accept the input rather than reprompt forever.
        return true
      }
    }
    default:
      return true
  }
}

/** True if "HH:mm" now falls inside a "HH:mm-HH:mm" window (over-midnight OK). */
export function isWithinTimeWindow(window: string, now = new Date()): boolean {
  const [from, to] = (window || '').split('-')
  if (!from || !to) return false
  const parse = (s: string) => {
    const [h, m] = s.trim().split(':').map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes()
  const f = parse(from)
  const t = parse(to)
  return f <= t ? mins >= f && mins < t : mins >= f || mins < t
}

/** Milliseconds a wait node parks the run for. Minimum one second. */
export function waitMs(cfg: WaitNodeConfig): number {
  const unitMs = cfg.unit === 'days' ? 86_400_000 : cfg.unit === 'hours' ? 3_600_000 : 60_000
  const amount = typeof cfg.amount === 'number' && Number.isFinite(cfg.amount) ? cfg.amount : 0
  return Math.max(1_000, amount * unitMs)
}

/**
 * Next due time for a schedule trigger, relative to `from`. Returns
 * null for a malformed config so the cron skips the flow instead of
 * spinning on it.
 */
export function nextScheduleRunAt(
  cfg: { frequency?: string; time_of_day?: string; day_of_week?: number },
  from = new Date()
): Date | null {
  const [hh, mm] = (cfg.time_of_day || '09:00').split(':').map(Number)
  const hour = Number.isFinite(hh) ? Math.min(Math.max(hh, 0), 23) : 9
  const minute = Number.isFinite(mm) ? Math.min(Math.max(mm, 0), 59) : 0

  if (cfg.frequency === 'hourly') {
    const next = new Date(from)
    next.setUTCMinutes(minute, 0, 0)
    if (next <= from) next.setUTCHours(next.getUTCHours() + 1)
    return next
  }

  if (cfg.frequency === 'daily') {
    const next = new Date(from)
    next.setUTCHours(hour, minute, 0, 0)
    if (next <= from) next.setUTCDate(next.getUTCDate() + 1)
    return next
  }

  if (cfg.frequency === 'weekly') {
    const target = Number.isFinite(cfg.day_of_week) ? Number(cfg.day_of_week) % 7 : 1
    const next = new Date(from)
    next.setUTCHours(hour, minute, 0, 0)
    const delta = (target - next.getUTCDay() + 7) % 7
    next.setUTCDate(next.getUTCDate() + delta)
    if (next <= from) next.setUTCDate(next.getUTCDate() + 7)
    return next
  }

  return null
}

// ============================================================
// DB I/O helpers
// ============================================================

function db(): Db {
  const client = createServiceClient()
  if (!client) throw new Error('Supabase service role client is not configured')
  return client
}

async function loadActiveRunForContact(
  client: Db,
  businessId: string,
  contactId: string
): Promise<FlowRunRow | null> {
  // The partial unique index makes ">1 active run per contact"
  // impossible by design, but `.maybeSingle()` throws on multiple rows,
  // which would kill dispatch for that contact entirely if a manual SQL
  // edit ever created one. `.limit(1)` is forgiving: take the newest and
  // let the timeout sweep retire the stale one.
  const { data, error } = await client
    .from('flow_runs')
    .select('*')
    .eq('business_id', businessId)
    .eq('contact_id', contactId)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)

  if (error) {
    console.error('[flows] loadActiveRunForContact:', error.message)
    return null
  }
  return ((data as FlowRunRow[] | null) ?? [])[0] ?? null
}

async function loadFlow(client: Db, flowId: string): Promise<FlowRow | null> {
  const { data, error } = await client.from('flows').select('*').eq('id', flowId).maybeSingle()
  if (error) {
    console.error('[flows] loadFlow:', error.message)
    return null
  }
  return (data as FlowRow | null) ?? null
}

/**
 * Load every node of a flow in one round trip, keyed by node_key, so
 * the advance loop runs in memory: a five-node auto-advancing chain
 * costs one SELECT, not five.
 */
async function loadAllNodes(client: Db, flowId: string): Promise<Map<string, FlowNodeRow>> {
  const { data, error } = await client.from('flow_nodes').select('*').eq('flow_id', flowId)
  if (error) {
    console.error('[flows] loadAllNodes:', error.message)
    return new Map()
  }
  const map = new Map<string, FlowNodeRow>()
  for (const row of (data ?? []) as FlowNodeRow[]) map.set(row.node_key, row)
  return map
}

async function logEvent(
  client: Db,
  flowRunId: string,
  eventType: FlowRunEventType,
  nodeKey: string | null,
  payload: Record<string, unknown> = {}
): Promise<void> {
  const { error } = await client
    .from('flow_run_events')
    .insert({ flow_run_id: flowRunId, event_type: eventType, node_key: nodeKey, payload })
  // Losing a log line must never abort a run.
  if (error) console.error('[flows] logEvent:', error.message)
}

/**
 * Has this Meta message id already been acted on for one of this
 * contact's runs? Meta retries deliveries, and re-advancing on a retry
 * would double-send the next prompt.
 *
 * Both `reply_received` AND `started` carry `wa_message_id`, and both
 * must be checked. wacrm's engine only looks at `reply_received`, which
 * leaves a gap: the message that *starts* a run is logged as `started`,
 * so a retry of the trigger message finds no `reply_received` row, is
 * treated as fresh input, and gets pushed through the fallback path —
 * re-sending the prompt the customer just received.
 */
async function isDuplicateInbound(
  client: Db,
  businessId: string,
  contactId: string,
  waMessageId: string
): Promise<boolean> {
  const { data: runs } = await client
    .from('flow_runs')
    .select('id')
    .eq('business_id', businessId)
    .eq('contact_id', contactId)
  if (!runs?.length) return false

  const { count } = await client
    .from('flow_run_events')
    .select('id', { count: 'exact', head: true })
    .in(
      'flow_run_id',
      (runs as { id: string }[]).map((r) => r.id)
    )
    .in('event_type', ['reply_received', 'started'])
    .filter('payload->>wa_message_id', 'eq', waMessageId)

  return (count ?? 0) > 0
}

async function endRun(
  client: Db,
  runId: string,
  status: 'completed' | 'handed_off' | 'timed_out' | 'failed',
  reason: string
): Promise<void> {
  await client
    .from('flow_runs')
    .update({ status, ended_at: new Date().toISOString(), end_reason: reason })
    .eq('id', runId)
}

/**
 * Optimistic UPDATE: only move `current_node_key` when it still holds
 * the value we read at the top of dispatch. If another webhook beat us
 * the pointer has already moved, our UPDATE matches zero rows, and we
 * treat that as a no-op rather than double-advancing.
 */
async function advanceCurrentNodeKey(
  client: Db,
  runId: string,
  expectedOldKey: string | null,
  newKey: string
): Promise<boolean> {
  let q = client
    .from('flow_runs')
    .update({ current_node_key: newKey, last_advanced_at: new Date().toISOString() })
    .eq('id', runId)
    .eq('status', 'active')

  // PostgREST: `.eq(col, null)` matches nothing, so null needs `.is()`.
  q = expectedOldKey === null ? q.is('current_node_key', null) : q.eq('current_node_key', expectedOldKey)

  const { data, error } = await q.select('id')
  if (error) {
    console.error('[flows] advanceCurrentNodeKey:', error.message)
    return false
  }
  return Array.isArray(data) && data.length > 0
}

// ============================================================
// Trigger matching
// ============================================================

async function findEntryFlow(
  client: Db,
  businessId: string,
  message: ParsedInbound,
  isFirstInbound: boolean
): Promise<FlowRow | null> {
  // Only text can match an entry trigger: an interactive reply is a
  // response to an existing prompt and never starts a new flow.
  if (message.kind !== 'text') return null

  const { data: flows, error } = await client
    .from('flows')
    .select('*')
    .eq('business_id', businessId)
    .eq('status', 'active')
    .in('trigger_type', ['keyword', 'first_inbound_message', 'inbound_message'])
    .order('created_at', { ascending: true })

  if (error || !flows) return null

  // Keyword flows win over catch-all ones: a specific trigger should
  // never be shadowed by a broad one that happens to be older.
  const typed = flows as FlowRow[]
  const ordered = [
    ...typed.filter((f) => f.trigger_type === 'keyword'),
    ...typed.filter((f) => f.trigger_type === 'first_inbound_message'),
    ...typed.filter((f) => f.trigger_type === 'inbound_message'),
  ]

  for (const flow of ordered) {
    if (!flow.entry_node_key) continue
    if (flow.trigger_type === 'keyword') {
      if (matchesKeywordTrigger(message.text, flow.trigger_config as unknown as KeywordTriggerConfig)) return flow
    } else if (flow.trigger_type === 'first_inbound_message') {
      if (isFirstInbound) return flow
    } else if (flow.trigger_type === 'inbound_message') {
      return flow
    }
  }
  return null
}

// ============================================================
// Node executors
// ============================================================

async function sendButtonsAndSuspend(client: Db, run: FlowRunRow, node: FlowNodeRow): Promise<void> {
  const cfg = node.config as unknown as SendButtonsNodeConfig
  const { wa_message_id } = await engineSendButtons(
    { businessId: run.business_id, contactId: run.contact_id! },
    {
      bodyText: interpolateVars(cfg.text, run.vars),
      headerText: cfg.header_text,
      footerText: cfg.footer_text,
      buttons: (cfg.buttons ?? []).map((b) => ({ id: b.reply_id, title: b.title })),
    }
  )
  await logEvent(client, run.id, 'message_sent', node.node_key, {
    node_type: 'send_buttons',
    wa_message_id,
  })
  // Stash our internal message id so the inbox can quote the prompt
  // the customer is replying to.
  await client
    .from('flow_runs')
    .update({ last_prompt_message_id: await findMessageIdByWaId(wa_message_id) })
    .eq('id', run.id)
}

async function sendListAndSuspend(client: Db, run: FlowRunRow, node: FlowNodeRow): Promise<void> {
  const cfg = node.config as unknown as SendListNodeConfig
  const { wa_message_id } = await engineSendList(
    { businessId: run.business_id, contactId: run.contact_id! },
    {
      bodyText: interpolateVars(cfg.text, run.vars),
      buttonLabel: cfg.button_label,
      headerText: cfg.header_text,
      footerText: cfg.footer_text,
      sections: (cfg.sections ?? []).map((s) => ({
        title: s.title,
        rows: (s.rows ?? []).map((r) => ({ id: r.reply_id, title: r.title, description: r.description })),
      })),
    }
  )
  await logEvent(client, run.id, 'message_sent', node.node_key, {
    node_type: 'send_list',
    wa_message_id,
  })
  await client
    .from('flow_runs')
    .update({ last_prompt_message_id: await findMessageIdByWaId(wa_message_id) })
    .eq('id', run.id)
}

async function executeHandoff(client: Db, run: FlowRunRow, node: FlowNodeRow): Promise<void> {
  const cfg = node.config as { note?: string }
  if (run.contact_id) {
    // EstateCall keeps conversation state on the contact row; flipping
    // it to `pending` is what surfaces the thread in the human queue.
    await markConversationPending(run.contact_id)
    await client.from('contacts').update({ bot_status: 'paused' }).eq('id', run.contact_id)
  }
  await logEvent(client, run.id, 'handoff', node.node_key, {
    note: cfg.note ? interpolateVars(cfg.note, run.vars) : null,
  })
  await endRun(client, run.id, 'handed_off', 'handoff_node')
}

/**
 * Resolve a condition's subject from run state / DB, then apply the
 * pure predicate. Split so the predicate stays testable without mocks.
 */
async function evaluateConditionNode(
  client: Db,
  run: FlowRunRow,
  cfg: ConditionNodeConfig
): Promise<boolean> {
  let subjectValue: string | undefined

  if (cfg.subject === 'var') {
    const v = run.vars[cfg.subject_key]
    subjectValue = v === undefined || v === null ? undefined : String(v)
  } else if (cfg.subject === 'message_text') {
    const v = run.vars._last_message_text
    subjectValue = v === undefined || v === null ? undefined : String(v)
  } else if (cfg.subject === 'time_of_day') {
    // A window predicate is inherently boolean, so `present` reads as
    // "we are inside the window".
    return isWithinTimeWindow(cfg.subject_key) === (cfg.operator !== 'absent')
  } else if (cfg.subject === 'tag') {
    const { count } = await client
      .from('contact_tags')
      .select('contact_id', { count: 'exact', head: true })
      .eq('contact_id', run.contact_id!)
      .eq('tag_id', cfg.subject_key)
    subjectValue = (count ?? 0) > 0 ? cfg.subject_key : undefined
  } else {
    const ALLOWED = ['name', 'phone_number', 'status', 'email', 'company'] as const
    if (!(ALLOWED as readonly string[]).includes(cfg.subject_key)) {
      throw new Error(`unsupported contact_field: ${cfg.subject_key}`)
    }
    const { data } = await client
      .from('contacts')
      .select(cfg.subject_key)
      .eq('id', run.contact_id!)
      .eq('business_id', run.business_id)
      .maybeSingle()
    const raw = (data as Record<string, unknown> | null)?.[cfg.subject_key]
    subjectValue = typeof raw === 'string' && raw.length > 0 ? raw : undefined
  }

  return evaluateConditionPredicate({
    operator: cfg.operator,
    subjectValue,
    configValue: cfg.value ? interpolateVars(cfg.value, run.vars) : cfg.value,
  })
}

async function executeSetTag(client: Db, run: FlowRunRow, cfg: SetTagNodeConfig): Promise<void> {
  if (!run.contact_id || !cfg.tag_id) throw new Error('set_tag needs a contact and a tag')

  // contact_tags has no business_id (its RLS keys off the parent
  // contact), so verify the tag belongs to this workspace before the
  // service-role write — otherwise a hand-edited config could attach a
  // foreign workspace's tag.
  const { data: tag } = await client
    .from('tags')
    .select('id')
    .eq('id', cfg.tag_id)
    .eq('business_id', run.business_id)
    .maybeSingle()
  if (!tag) throw new Error('tag does not belong to this workspace')

  if (cfg.mode === 'add') {
    await client
      .from('contact_tags')
      .upsert({ contact_id: run.contact_id, tag_id: cfg.tag_id }, { onConflict: 'contact_id,tag_id' })
  } else {
    await client
      .from('contact_tags')
      .delete()
      .eq('contact_id', run.contact_id)
      .eq('tag_id', cfg.tag_id)
  }
}

async function executeWebhook(
  client: Db,
  run: FlowRunRow,
  cfg: WebhookNodeConfig
): Promise<Record<string, unknown> | null> {
  if (!cfg.url) throw new Error('webhook needs a url')

  // The URL is author-controlled and we make the request server-side,
  // so refuse anything resolving to a private/loopback/reserved address.
  if (!(await isDeliverableUrl(cfg.url))) {
    throw new Error('webhook destination is not allowed')
  }

  const body = cfg.body_template
    ? interpolateVars(cfg.body_template, run.vars)
    : JSON.stringify({
        flow_run_id: run.id,
        flow_id: run.flow_id,
        contact_id: run.contact_id,
        vars: run.vars,
      })

  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cfg.headers ?? {}) },
    body,
    // Never follow redirects: a public URL could 3xx-bounce to an
    // internal address and defeat the guard above. Bound the request so
    // a hung host can't tie up the runner.
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  })

  if (!res.ok) throw new Error(`webhook returned ${res.status}`)

  if (!cfg.save_response_as) return null

  const text = await res.text().catch(() => '')
  let parsed: unknown = text
  try {
    parsed = JSON.parse(text)
  } catch {
    // Not JSON — store the raw body, capped so a huge response can't
    // bloat the run row.
    parsed = text.slice(0, 4000)
  }

  const vars = { ...run.vars, [cfg.save_response_as]: parsed }
  await client.from('flow_runs').update({ vars }).eq('id', run.id)
  run.vars = vars
  return vars
}

async function executeCreateTicket(
  client: Db,
  run: FlowRunRow,
  cfg: CreateTicketNodeConfig
): Promise<void> {
  if (!run.contact_id) throw new Error('create_ticket needs a contact')

  const { data: contact } = await client
    .from('contacts')
    .select('name, phone_number, email')
    .eq('id', run.contact_id)
    .eq('business_id', run.business_id)
    .maybeSingle()

  const row = contact as { name?: string | null; phone_number?: string; email?: string | null } | null
  const subject = interpolateVars(cfg.subject || 'Flow request', run.vars) || 'Flow request'
  const message =
    interpolateVars(cfg.message || '', run.vars) ||
    String(run.vars._last_message_text ?? 'Ticket opened automatically by a flow.')

  const { data: ticket, error } = await client
    .from('tickets')
    .insert({
      business_id: run.business_id,
      // `tickets.client_email` is NOT NULL; WhatsApp contacts often have
      // no email, so fall back to a stable phone-derived placeholder
      // rather than dropping the ticket.
      client_email: row?.email || `${row?.phone_number || 'unknown'}@whatsapp.local`,
      client_name: row?.name || row?.phone_number || 'WhatsApp contact',
      subject,
      status: 'open',
    })
    .select('id')
    .single()

  if (error) throw new Error(`create_ticket failed: ${error.message}`)

  await client.from('ticket_messages').insert({
    ticket_id: (ticket as { id: string }).id,
    sender_type: 'client',
    sender_name: row?.name || row?.phone_number || 'WhatsApp contact',
    message,
  })
}

// ============================================================
// The synchronous advance loop
//
// Walks auto-advancing nodes until it hits one that suspends
// (send_buttons / send_list / collect_input / wait) or terminates
// (handoff / end). Each suspending node persists the new
// current_node_key before returning.
// ============================================================

type AdvanceOutcome = 'advanced' | 'completed' | 'handed_off' | 'waiting'

async function advanceFromNodeKey(
  client: Db,
  run: FlowRunRow,
  startNodeKey: string,
  nodes: Map<string, FlowNodeRow>
): Promise<{ outcome: AdvanceOutcome }> {
  let currentKey: string | null = startNodeKey

  for (let safety = 0; safety < MAX_ADVANCE_STEPS; safety += 1) {
    if (!currentKey) {
      await logEvent(client, run.id, 'error', null, { reason: 'next_node_key was empty mid-advance' })
      await endRun(client, run.id, 'failed', 'missing_next_node')
      return { outcome: 'completed' }
    }

    const node: FlowNodeRow | null = nodes.get(currentKey) ?? null
    if (!node) {
      await logEvent(client, run.id, 'error', currentKey, { reason: 'node_not_found' })
      await endRun(client, run.id, 'failed', 'node_not_found')
      return { outcome: 'completed' }
    }

    await logEvent(client, run.id, 'node_entered', node.node_key, { node_type: node.node_type })

    switch (node.node_type) {
      case 'start': {
        currentKey = (node.config as unknown as StartNodeConfig).next_node_key
        continue
      }

      case 'send_message': {
        const cfg = node.config as unknown as SendMessageNodeConfig
        try {
          const { wa_message_id } = await engineSendText(
            { businessId: run.business_id, contactId: run.contact_id! },
            interpolateVars(cfg.text, run.vars)
          )
          await logEvent(client, run.id, 'message_sent', node.node_key, {
            node_type: 'send_message',
            wa_message_id,
          })
        } catch (err) {
          return failNode(client, run, node.node_key, 'send_text_failed', err)
        }
        currentKey = cfg.next_node_key
        continue
      }

      case 'send_media': {
        const cfg = node.config as unknown as SendMediaNodeConfig
        try {
          const { wa_message_id } = await engineSendMedia(
            { businessId: run.business_id, contactId: run.contact_id! },
            {
              mediaType: cfg.media_type,
              mediaUrl: cfg.media_url,
              caption: cfg.caption ? interpolateVars(cfg.caption, run.vars) : undefined,
              filename: cfg.filename,
            }
          )
          await logEvent(client, run.id, 'message_sent', node.node_key, {
            node_type: 'send_media',
            media_type: cfg.media_type,
            wa_message_id,
          })
        } catch (err) {
          return failNode(client, run, node.node_key, 'send_media_failed', err)
        }
        currentKey = cfg.next_node_key
        continue
      }

      case 'send_template': {
        const cfg = node.config as unknown as SendTemplateNodeConfig
        try {
          // Meta templates use positional {{1}}, {{2}}, … so params must
          // be emitted in strict numeric order. A lexicographic sort
          // yields "1", "10", "2", … and silently scrambles every
          // template with ten or more variables.
          const params = cfg.variables
            ? Object.keys(cfg.variables)
                .sort((a, b) => {
                  const na = Number(a)
                  const nb = Number(b)
                  const aNum = Number.isFinite(na)
                  const bNum = Number.isFinite(nb)
                  if (aNum && bNum) return na - nb
                  if (aNum) return -1
                  if (bNum) return 1
                  return a.localeCompare(b)
                })
                .map((k) => interpolateVars(String(cfg.variables![k]), run.vars))
            : []
          const { wa_message_id } = await engineSendTemplate(
            { businessId: run.business_id, contactId: run.contact_id! },
            { templateName: cfg.template_name, language: cfg.language, params }
          )
          await logEvent(client, run.id, 'message_sent', node.node_key, {
            node_type: 'send_template',
            template: cfg.template_name,
            wa_message_id,
          })
        } catch (err) {
          return failNode(client, run, node.node_key, 'send_template_failed', err)
        }
        currentKey = cfg.next_node_key
        continue
      }

      case 'condition': {
        const cfg = node.config as unknown as ConditionNodeConfig
        let branch: 'true' | 'false'
        try {
          branch = (await evaluateConditionNode(client, run, cfg)) ? 'true' : 'false'
        } catch (err) {
          return failNode(client, run, node.node_key, 'condition_evaluation_failed', err)
        }
        currentKey = branch === 'true' ? cfg.true_next : cfg.false_next
        await logEvent(client, run.id, 'node_entered', node.node_key, {
          condition_result: branch,
          advancing_to: currentKey,
        })
        continue
      }

      case 'set_tag': {
        const cfg = node.config as unknown as SetTagNodeConfig
        try {
          await executeSetTag(client, run, cfg)
        } catch (err) {
          // Non-fatal: a tag-write failure shouldn't strand the customer
          // mid-conversation. Log it and keep going.
          await logEvent(client, run.id, 'error', node.node_key, {
            reason: 'set_tag_failed',
            detail: errText(err),
          })
        }
        currentKey = cfg.next_node_key
        continue
      }

      case 'webhook': {
        const cfg = node.config as unknown as WebhookNodeConfig
        try {
          await executeWebhook(client, run, cfg)
          await logEvent(client, run.id, 'node_entered', node.node_key, { webhook: 'ok' })
        } catch (err) {
          return failNode(client, run, node.node_key, 'webhook_failed', err)
        }
        currentKey = cfg.next_node_key
        continue
      }

      case 'create_ticket': {
        const cfg = node.config as unknown as CreateTicketNodeConfig
        try {
          await executeCreateTicket(client, run, cfg)
          await logEvent(client, run.id, 'node_entered', node.node_key, { ticket: 'created' })
        } catch (err) {
          return failNode(client, run, node.node_key, 'create_ticket_failed', err)
        }
        currentKey = cfg.next_node_key
        continue
      }

      case 'wait': {
        const cfg = node.config as unknown as WaitNodeConfig
        if (!cfg.next_node_key) {
          return failNode(client, run, node.node_key, 'wait_missing_next', new Error('no next node'))
        }
        // Park the run: enqueue for the cron and stop this pass. The run
        // stays `active` so a customer reply mid-wait still reaches
        // handleReplyForActiveRun.
        const runAt = new Date(Date.now() + waitMs(cfg)).toISOString()
        const { error } = await client.from('flow_pending_runs').insert({
          flow_run_id: run.id,
          flow_id: run.flow_id,
          business_id: run.business_id,
          resume_node_key: cfg.next_node_key,
          run_at: runAt,
          status: 'pending',
        })
        if (error) {
          return failNode(client, run, node.node_key, 'wait_enqueue_failed', new Error(error.message))
        }
        await logEvent(client, run.id, 'waiting', node.node_key, {
          resume_at: runAt,
          amount: cfg.amount,
          unit: cfg.unit,
        })
        await advanceCurrentNodeKey(client, run.id, run.current_node_key, node.node_key)
        return { outcome: 'waiting' }
      }

      case 'collect_input': {
        const cfg = node.config as unknown as CollectInputNodeConfig
        try {
          const { wa_message_id } = await engineSendText(
            { businessId: run.business_id, contactId: run.contact_id! },
            interpolateVars(cfg.prompt_text, run.vars)
          )
          await logEvent(client, run.id, 'message_sent', node.node_key, {
            node_type: 'collect_input',
            wa_message_id,
          })
          await client
            .from('flow_runs')
            .update({ last_prompt_message_id: await findMessageIdByWaId(wa_message_id) })
            .eq('id', run.id)
        } catch (err) {
          return failNode(client, run, node.node_key, 'collect_input_prompt_failed', err)
        }
        await persistSuspend(client, run, node.node_key)
        return { outcome: 'advanced' }
      }

      case 'send_buttons': {
        try {
          await sendButtonsAndSuspend(client, run, node)
        } catch (err) {
          return failNode(client, run, node.node_key, 'send_buttons_failed', err)
        }
        await persistSuspend(client, run, node.node_key)
        return { outcome: 'advanced' }
      }

      case 'send_list': {
        try {
          await sendListAndSuspend(client, run, node)
        } catch (err) {
          return failNode(client, run, node.node_key, 'send_list_failed', err)
        }
        await persistSuspend(client, run, node.node_key)
        return { outcome: 'advanced' }
      }

      case 'handoff': {
        await executeHandoff(client, run, node)
        return { outcome: 'handed_off' }
      }

      case 'end': {
        await logEvent(client, run.id, 'completed', node.node_key, {})
        await endRun(client, run.id, 'completed', 'end_node')
        return { outcome: 'completed' }
      }

      default: {
        // Unreachable given the CHECK constraint, but a hand-inserted
        // row shouldn't spin the loop.
        await logEvent(client, run.id, 'error', node.node_key, {
          reason: `unknown_node_type:${node.node_type}`,
        })
        await endRun(client, run.id, 'failed', 'unknown_node_type')
        return { outcome: 'completed' }
      }
    }
  }

  await logEvent(client, run.id, 'error', currentKey, { reason: 'advance_loop_safety_break' })
  await endRun(client, run.id, 'failed', 'advance_loop_overflow')
  return { outcome: 'completed' }
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function failNode(
  client: Db,
  run: FlowRunRow,
  nodeKey: string,
  reason: string,
  err: unknown
): Promise<{ outcome: AdvanceOutcome }> {
  await logEvent(client, run.id, 'error', nodeKey, { reason, detail: errText(err) })
  await endRun(client, run.id, 'failed', reason)
  return { outcome: 'completed' }
}

async function persistSuspend(client: Db, run: FlowRunRow, nodeKey: string): Promise<void> {
  const ok = await advanceCurrentNodeKey(client, run.id, run.current_node_key, nodeKey)
  if (!ok) {
    await logEvent(client, run.id, 'error', nodeKey, { reason: 'lost_race_during_advance' })
  } else {
    run.current_node_key = nodeKey
  }
}

// ============================================================
// Public entry points
// ============================================================

/**
 * Called by the WhatsApp webhook for every inbound message. Never
 * throws — the webhook is fire-and-forget.
 */
export async function dispatchInboundToFlows(
  input: DispatchInboundInput
): Promise<DispatchInboundResult> {
  let client: Db
  try {
    client = db()
  } catch {
    return { consumed: false, outcome: 'no_match' }
  }

  try {
    const activeRun = await loadActiveRunForContact(client, input.businessId, input.contactId)

    if (activeRun) {
      // Idempotency only matters when a run already exists; for new
      // runs the partial unique index catches duplicate starts.
      const dupe = await isDuplicateInbound(
        client,
        input.businessId,
        input.contactId,
        input.message.wa_message_id
      )
      if (dupe) {
        return {
          consumed: true,
          flow_run_id: activeRun.id,
          outcome: 'duplicate_inbound_ignored',
        }
      }
      const nodes = await loadAllNodes(client, activeRun.flow_id)
      return handleReplyForActiveRun(client, activeRun, input.message, nodes)
    }

    const flow = await findEntryFlow(
      client,
      input.businessId,
      input.message,
      input.isFirstInboundMessage
    )
    if (!flow?.entry_node_key) return { consumed: false, outcome: 'no_match' }

    const nodes = await loadAllNodes(client, flow.id)
    return startRun(client, flow, {
      contactId: input.contactId,
      triggerEvent: flow.trigger_type,
      nodes,
      initialVars:
        input.message.kind === 'text'
          ? { _last_message_text: input.message.text }
          : { _last_message_text: input.message.reply_title },
      waMessageId: input.message.wa_message_id,
    })
  } catch (err) {
    console.error('[flows] dispatchInboundToFlows threw:', errText(err))
    return { consumed: false, outcome: 'no_match' }
  }
}

async function handleReplyForActiveRun(
  client: Db,
  run: FlowRunRow,
  message: ParsedInbound,
  nodes: Map<string, FlowNodeRow>
): Promise<DispatchInboundResult> {
  // We deliberately never persist the raw customer text into the event
  // payload: a collect_input prompt asking for a card number would
  // otherwise leave the value in flow_run_events forever, readable by
  // anyone with access to the run-history screen. Length is enough for
  // "did they actually reply?" debugging.
  await logEvent(client, run.id, 'reply_received', run.current_node_key, {
    wa_message_id: message.wa_message_id,
    reply_kind: message.kind,
    reply_id: message.kind === 'interactive_reply' ? message.reply_id : null,
    text_length: message.kind === 'text' ? message.text.length : null,
  })

  // Keep the latest inbound text available to {{message.text}} and to
  // `message_text` conditions downstream.
  const latestText = message.kind === 'text' ? message.text : message.reply_title
  run.vars = { ...run.vars, _last_message_text: latestText }
  await client.from('flow_runs').update({ vars: run.vars }).eq('id', run.id)

  if (!run.current_node_key) {
    // An active run with no current node is malformed. Fail it rather
    // than spin on every subsequent message.
    await endRun(client, run.id, 'failed', 'active_run_missing_current_node')
    return { consumed: true, flow_run_id: run.id, outcome: 'no_match' }
  }

  const currentNode = nodes.get(run.current_node_key) ?? null
  if (!currentNode) {
    await endRun(client, run.id, 'failed', 'current_node_not_found')
    return { consumed: true, flow_run_id: run.id, outcome: 'no_match' }
  }

  // A run parked at a wait node keeps waiting: the customer messaging
  // mid-delay shouldn't skip the timer. Report not-consumed so the AI
  // auto-reply can answer them in the meantime.
  if (currentNode.node_type === 'wait') {
    return { consumed: false, flow_run_id: run.id, outcome: 'waiting' }
  }

  // Two ways a reply advances a run:
  //   1. An interactive tap on a send_buttons / send_list node.
  //   2. A text reply on a collect_input node — captured into vars.
  // Everything else falls through to the fallback policy.
  let matched: string | null = null

  if (
    message.kind === 'interactive_reply' &&
    (currentNode.node_type === 'send_buttons' || currentNode.node_type === 'send_list')
  ) {
    matched = matchReplyId(currentNode, message.reply_id)
  } else if (message.kind === 'text' && currentNode.node_type === 'collect_input') {
    const cfg = currentNode.config as unknown as CollectInputNodeConfig
    const captured = message.text.trim()
    if (cfg.var_key && validateCapturedInput(captured, cfg)) {
      const newVars = { ...run.vars, [cfg.var_key]: captured }
      const { error } = await client
        .from('flow_runs')
        .update({ vars: newVars, reprompt_count: 0 })
        .eq('id', run.id)
      if (!error) {
        // Mirror into the in-memory run so downstream interpolation in
        // the advance loop sees the capture without a re-SELECT.
        run.vars = newVars
        run.reprompt_count = 0
        await logEvent(client, run.id, 'node_entered', currentNode.node_key, {
          captured_key: cfg.var_key,
          captured_length: captured.length,
        })
        matched = cfg.next_node_key
      }
    }
  } else if (message.kind === 'text' && currentNode.node_type === 'send_buttons') {
    // Customers frequently type the button label instead of tapping it.
    // Accept an exact (case-insensitive) title match — wacrm's engine
    // reprompts here, which reads as the bot ignoring a correct answer.
    const cfg = currentNode.config as unknown as SendButtonsNodeConfig
    const typed = message.text.trim().toLowerCase()
    const hit = (cfg.buttons ?? []).find(
      (b) => b.title?.trim().toLowerCase() === typed || b.reply_id?.toLowerCase() === typed
    )
    if (hit) matched = hit.next_node_key
  }

  if (matched) {
    if (run.reprompt_count !== 0) {
      const { error } = await client.from('flow_runs').update({ reprompt_count: 0 }).eq('id', run.id)
      if (!error) run.reprompt_count = 0
    }
    const outcome = await advanceFromNodeKey(client, run, matched, nodes)
    return { consumed: true, flow_run_id: run.id, outcome: outcome.outcome }
  }

  // No match → apply the fallback policy.
  const policy = resolveFallbackPolicy((await loadFlow(client, run.flow_id))?.fallback_policy)
  const newReprompts = run.reprompt_count + 1
  await client.from('flow_runs').update({ reprompt_count: newReprompts }).eq('id', run.id)
  run.reprompt_count = newReprompts

  const action = decideFallback({ policy, reprompt_count: newReprompts })
  await logEvent(client, run.id, 'fallback_fired', run.current_node_key, {
    action: action.type,
    reprompt_count: newReprompts,
  })

  if (action.type === 'ignore') {
    // Don't consume — let the AI auto-reply have a shot at it.
    return { consumed: false, flow_run_id: run.id, outcome: 'no_match' }
  }

  if (action.type === 'reprompt') {
    try {
      if (currentNode.node_type === 'send_buttons') {
        await sendButtonsAndSuspend(client, run, currentNode)
      } else if (currentNode.node_type === 'send_list') {
        await sendListAndSuspend(client, run, currentNode)
      } else if (currentNode.node_type === 'collect_input') {
        const cfg = currentNode.config as unknown as CollectInputNodeConfig
        await engineSendText(
          { businessId: run.business_id, contactId: run.contact_id! },
          interpolateVars(cfg.prompt_text, run.vars)
        )
      }
    } catch (err) {
      await logEvent(client, run.id, 'error', currentNode.node_key, {
        reason: 'reprompt_send_failed',
        detail: errText(err),
      })
    }
    return { consumed: true, flow_run_id: run.id, outcome: 'fallback_fired' }
  }

  if (action.type === 'handoff') {
    if (run.contact_id) {
      await markConversationPending(run.contact_id)
      await client.from('contacts').update({ bot_status: 'paused' }).eq('id', run.contact_id)
    }
    await logEvent(client, run.id, 'handoff', run.current_node_key, { reason: 'fallback_exhausted' })
    await endRun(client, run.id, 'handed_off', 'fallback_exhausted')
    return { consumed: true, flow_run_id: run.id, outcome: 'handed_off' }
  }

  await endRun(client, run.id, 'completed', 'fallback_exhausted_end')
  return { consumed: true, flow_run_id: run.id, outcome: 'completed' }
}

async function startRun(
  client: Db,
  flow: FlowRow,
  opts: {
    contactId: string
    triggerEvent: string
    nodes: Map<string, FlowNodeRow>
    initialVars?: Record<string, unknown>
    waMessageId?: string
  }
): Promise<DispatchInboundResult> {
  const { data: inserted, error } = await client
    .from('flow_runs')
    .insert({
      flow_id: flow.id,
      business_id: flow.business_id,
      contact_id: opts.contactId,
      status: 'active',
      current_node_key: flow.entry_node_key,
      trigger_event: opts.triggerEvent,
      vars: opts.initialVars ?? {},
    })
    .select('*')
    .maybeSingle()

  if (error) {
    // 23505 = unique_violation on idx_one_active_flow_run_per_contact:
    // another delivery is already starting this run.
    const msg = error.message ?? ''
    if (error.code === '23505' || msg.includes('duplicate key')) {
      return { consumed: true, outcome: 'duplicate_inbound_ignored' }
    }
    console.error('[flows] startRun insert:', msg)
    return { consumed: false, outcome: 'no_match' }
  }

  const run = inserted as FlowRunRow
  await logEvent(client, run.id, 'started', flow.entry_node_key, {
    flow_id: flow.id,
    trigger_type: flow.trigger_type,
    wa_message_id: opts.waMessageId ?? null,
  })

  // Atomic RPC rather than read-modify-write: two concurrent starts on
  // the same flow would otherwise both read N and both write N+1.
  const { error: incErr } = await client.rpc('increment_flow_execution_count', { p_flow_id: flow.id })
  if (incErr) console.error('[flows] execution_count rpc:', incErr.message)

  const outcome = await advanceFromNodeKey(client, run, flow.entry_node_key!, opts.nodes)
  return {
    consumed: true,
    flow_run_id: run.id,
    outcome: outcome.outcome === 'advanced' ? 'started' : outcome.outcome,
  }
}

/**
 * Start a flow for one contact outside the inbound path — used by the
 * "Run now" button, the `new_contact` trigger, and scheduled fan-out.
 */
export async function startFlowForContact(args: {
  flowId: string
  contactId: string
  triggerEvent?: string
}): Promise<DispatchInboundResult> {
  let client: Db
  try {
    client = db()
  } catch {
    return { consumed: false, outcome: 'no_match' }
  }

  const flow = await loadFlow(client, args.flowId)
  if (!flow || !flow.entry_node_key) return { consumed: false, outcome: 'no_match' }

  // Refuse to double-start: one active run per contact is the invariant
  // the DB index enforces, and reporting it here gives a clearer API
  // response than a 23505.
  const existing = await loadActiveRunForContact(client, flow.business_id, args.contactId)
  if (existing) {
    return { consumed: true, flow_run_id: existing.id, outcome: 'duplicate_inbound_ignored' }
  }

  const nodes = await loadAllNodes(client, flow.id)
  return startRun(client, flow, {
    contactId: args.contactId,
    triggerEvent: args.triggerEvent ?? 'manual',
    nodes,
  })
}

/**
 * Fire every active `new_contact` flow for a freshly created contact.
 * Called from the contact-creation paths (WhatsApp inbound upsert and
 * the CRM contacts API). Never throws — callers are fire-and-forget.
 */
export async function dispatchNewContactToFlows(args: {
  businessId: string
  contactId: string
}): Promise<void> {
  try {
    const client = db()
    const { data: flows } = await client
      .from('flows')
      .select('*')
      .eq('business_id', args.businessId)
      .eq('status', 'active')
      .eq('trigger_type', 'new_contact')
      .order('created_at', { ascending: true })

    for (const flow of ((flows as FlowRow[] | null) ?? []).filter((f) => f.entry_node_key)) {
      const nodes = await loadAllNodes(client, flow.id)
      const result = await startRun(client, flow, {
        contactId: args.contactId,
        triggerEvent: 'new_contact',
        nodes,
      })
      // One active run per contact: once a flow claims the contact, the
      // rest would collide on the unique index anyway.
      if (result.consumed) break
    }
  } catch (err) {
    console.error('[flows] dispatchNewContactToFlows:', errText(err))
  }
}

/**
 * Resume a run parked at a wait node. Called by the cron endpoint after
 * it claims a due `flow_pending_runs` row.
 */
export async function resumePendingRun(pending: {
  id: string
  flow_run_id: string
  resume_node_key: string
}): Promise<void> {
  const client = db()

  const { data } = await client.from('flow_runs').select('*').eq('id', pending.flow_run_id).maybeSingle()
  const run = data as FlowRunRow | null

  if (!run || run.status !== 'active') {
    // The run ended while parked (customer was handed off, or the
    // timeout sweep retired it) — drop the queue row.
    await client.from('flow_pending_runs').update({ status: 'done' }).eq('id', pending.id)
    return
  }

  try {
    const nodes = await loadAllNodes(client, run.flow_id)
    await advanceFromNodeKey(client, run, pending.resume_node_key, nodes)
    await client.from('flow_pending_runs').update({ status: 'done' }).eq('id', pending.id)
  } catch (err) {
    console.error('[flows] resumePendingRun:', errText(err))
    await logEvent(client, run.id, 'error', pending.resume_node_key, {
      reason: 'resume_failed',
      detail: errText(err),
    })
    await client.from('flow_pending_runs').update({ status: 'failed' }).eq('id', pending.id)
  }
}

/**
 * Retire runs that have sat untouched past their flow's
 * `on_timeout_hours`. Called by the cron endpoint.
 *
 * Runs parked at a wait node are skipped — their delay may legitimately
 * exceed the reply timeout.
 */
export async function sweepTimedOutRuns(limit = 200): Promise<number> {
  const client = db()

  const { data: runs } = await client
    .from('flow_runs')
    .select('id, flow_id, current_node_key, contact_id, business_id, last_advanced_at')
    .eq('status', 'active')
    .order('last_advanced_at', { ascending: true })
    .limit(limit)

  const rows = (runs as (Pick<
    FlowRunRow,
    'id' | 'flow_id' | 'current_node_key' | 'contact_id' | 'business_id' | 'last_advanced_at'
  >)[] | null) ?? []
  if (rows.length === 0) return 0

  // One policy lookup per distinct flow rather than per run.
  const policies = new Map<string, number>()
  let swept = 0

  for (const run of rows) {
    let hours = policies.get(run.flow_id)
    if (hours === undefined) {
      const flow = await loadFlow(client, run.flow_id)
      hours = resolveFallbackPolicy(flow?.fallback_policy).on_timeout_hours
      policies.set(run.flow_id, hours)
    }

    const age = Date.now() - new Date(run.last_advanced_at).getTime()
    if (age < hours * 3_600_000) continue

    // Don't retire a run whose delay hasn't elapsed yet.
    const { data: pending } = await client
      .from('flow_pending_runs')
      .select('id')
      .eq('flow_run_id', run.id)
      .eq('status', 'pending')
      .limit(1)
    if ((pending as unknown[] | null)?.length) continue

    await logEvent(client, run.id, 'timeout', run.current_node_key, { idle_hours: Math.round(age / 3_600_000) })
    await endRun(client, run.id, 'timed_out', 'idle_timeout')
    swept += 1
  }

  return swept
}

/**
 * Fire every schedule-triggered flow that is due, then reschedule it.
 * Called by the cron endpoint.
 */
export async function runDueScheduledFlows(): Promise<number> {
  const client = db()
  const now = new Date()

  const { data: flows } = await client
    .from('flows')
    .select('*')
    .eq('status', 'active')
    .eq('trigger_type', 'schedule')
    .or(`next_run_at.is.null,next_run_at.lte.${now.toISOString()}`)
    .limit(50)

  const rows = (flows as FlowRow[] | null) ?? []
  let started = 0

  for (const flow of rows) {
    const cfg = flow.trigger_config as {
      frequency?: string
      time_of_day?: string
      day_of_week?: number
      audience?: string
      tag_id?: string
    }
    const next = nextScheduleRunAt(cfg, now)

    // Claim the flow up front so an overlapping cron invocation doesn't
    // fan out the same flow twice.
    await client
      .from('flows')
      .update({ next_run_at: next ? next.toISOString() : null })
      .eq('id', flow.id)

    // A first-ever tick just establishes the schedule; firing on the
    // first cron after activation would surprise the author.
    if (!flow.next_run_at || !flow.entry_node_key) continue

    let query = client
      .from('contacts')
      .select('id')
      .eq('business_id', flow.business_id)
      .limit(500)

    if (cfg.audience === 'tagged' && cfg.tag_id) {
      const { data: tagged } = await client
        .from('contact_tags')
        .select('contact_id')
        .eq('tag_id', cfg.tag_id)
      const ids = ((tagged as { contact_id: string }[] | null) ?? []).map((t) => t.contact_id)
      if (ids.length === 0) continue
      query = query.in('id', ids)
    }

    const { data: contacts } = await query
    const nodes = await loadAllNodes(client, flow.id)

    for (const contact of ((contacts as { id: string }[] | null) ?? [])) {
      const active = await loadActiveRunForContact(client, flow.business_id, contact.id)
      if (active) continue
      const result = await startRun(client, flow, {
        contactId: contact.id,
        triggerEvent: 'schedule',
        nodes,
      })
      if (result.consumed) started += 1
    }
  }

  return started
}
