/**
 * Type definitions for the Flows runtime.
 *
 * Ported from wacrm's `src/lib/flows/types.ts`, with the node set
 * widened to absorb the step types that live in wacrm's separate
 * Automations feature (`wait`, `webhook`, `send_template`) and
 * `create_deal` replaced by `create_ticket` (we have tickets, not a
 * deals pipeline).
 *
 * These mirror the Supabase schema in
 * `supabase/migrations/add_flows.sql` (`flows`, `flow_nodes`,
 * `flow_runs`, `flow_run_events`, `flow_pending_runs`) plus the
 * discriminated unions the engine typechecks node configs against.
 *
 * Schema invariants enforced here that the DB CHECK constraints don't:
 *   - Each node_type maps to exactly one config shape. Adding a node
 *     type means adding its config interface AND extending
 *     `FlowNodeConfig`, so the engine's exhaustiveness checks light up.
 *   - Edges live INSIDE the config: each button row / list row /
 *     condition branch carries its own `next_node_key`. The DB doesn't
 *     model this; `validate.ts` catches missing or orphan edges at
 *     save time.
 *
 * `next_node_key` is the stable string in `flow_nodes.node_key`, not a
 * UUID, so flows can be cloned or shipped as templates without
 * rewriting references inside JSONB.
 */

// ============================================================
// Node configs (discriminated union by node_type)
// ============================================================

export interface StartNodeConfig {
  /** node_key of the first real node to advance to. */
  next_node_key: string
}

export interface SendMessageNodeConfig {
  /** Plain text sent to the customer; interpolates {{vars.x}}. */
  text: string
  next_node_key: string
}

export interface SendButtonsNodeConfig {
  text: string
  header_text?: string
  footer_text?: string
  /** 1-3 buttons; Meta's cap is enforced again at send time. */
  buttons: Array<{
    /** Stable id Meta echoes back when this button is tapped. */
    reply_id: string
    /** Visible label (Meta truncates past 20 chars). */
    title: string
    /** node_key to advance to when tapped. */
    next_node_key: string
  }>
}

export interface SendListNodeConfig {
  text: string
  /** Label of the tap-to-expand button on the bubble. */
  button_label: string
  header_text?: string
  footer_text?: string
  /** 1-10 rows TOTAL across sections; Meta counts them globally. */
  sections: Array<{
    title?: string
    rows: Array<{
      reply_id: string
      title: string
      description?: string
      next_node_key: string
    }>
  }>
}

/**
 * Sends one image / video / document, then auto-advances.
 *
 * One node with a `media_type` discriminator rather than three node
 * types: Meta's payload differs only in the top-level key and the
 * filename-on-document quirk, so three types would triple the builder
 * forms and engine cases for no behavioural difference.
 */
export interface SendMediaNodeConfig {
  media_type: 'image' | 'video' | 'document'
  /** Public URL Meta fetches at send time. */
  media_url: string
  /** Caption shown under the media (Meta caps at 1024 chars). */
  caption?: string
  /** Filename shown to the recipient. Documents only. */
  filename?: string
  next_node_key: string
}

/**
 * Sends a pre-approved Meta message template — the only way to open a
 * conversation outside the 24-hour customer service window.
 */
export interface SendTemplateNodeConfig {
  template_name: string
  language?: string
  /**
   * Positional body parameters. Meta templates use {{1}}, {{2}}, … so
   * these MUST be emitted in numeric order; the engine sorts numerically
   * rather than lexicographically (which would give 1, 10, 2, …).
   */
  variables?: Record<string, string>
  next_node_key: string
}

export interface HandoffNodeConfig {
  /** Internal note written to flow_run_events.payload.note. */
  note?: string
}

/**
 * Captures the customer's next free-text reply into
 * `flow_runs.vars[var_key]`, then advances.
 */
export interface CollectInputNodeConfig {
  /** Prompt sent before the customer replies. */
  prompt_text: string
  /** Key the captured text is stored under in `flow_runs.vars`. */
  var_key: string
  /** Rejects a reply that doesn't match; the run reprompts. */
  validation?: 'any' | 'email' | 'phone' | 'number' | 'regex'
  /** Used only when `validation === 'regex'`. */
  regex?: string
  next_node_key: string
}

export type ConditionOperator = 'equals' | 'contains' | 'present' | 'absent'
export type ConditionSubject = 'var' | 'tag' | 'contact_field' | 'message_text' | 'time_of_day'

/**
 * Routes the run on a predicate over the contact's tags, fields, the
 * inbound text, the time of day, or a captured var. Always
 * auto-advances — no Meta call, no customer input.
 */
export interface ConditionNodeConfig {
  subject: ConditionSubject
  /**
   * For `var`: the key in flow_runs.vars.
   * For `tag`: the tag UUID (matched against contact_tags).
   * For `contact_field`: one of 'name' | 'phone_number' | 'status'.
   * For `time_of_day`: a "HH:mm-HH:mm" window (over-midnight allowed).
   * Ignored for `message_text`.
   */
  subject_key: string
  operator: ConditionOperator
  /** Compared against the subject for equals/contains. */
  value?: string
  /** node_key taken when the predicate is true. */
  true_next: string
  /** node_key taken when it is false. */
  false_next: string
}

export interface SetTagNodeConfig {
  mode: 'add' | 'remove'
  /** Tag UUID; the builder picks from the workspace's tags. */
  tag_id: string
  next_node_key: string
}

/**
 * Suspends the run for a fixed delay. Enqueues a `flow_pending_runs`
 * row; `/api/flows/cron` resumes from `next_node_key` when due.
 */
export interface WaitNodeConfig {
  amount: number
  unit: 'minutes' | 'hours' | 'days'
  next_node_key: string
}

/**
 * POSTs to an external URL. The destination is author-controlled and
 * the request is made by our server, so the engine runs an SSRF guard
 * before dialling.
 */
export interface WebhookNodeConfig {
  url: string
  /** Extra request headers. */
  headers?: Record<string, string>
  /**
   * Request body; interpolates {{vars.x}} and {{message.text}}. When
   * omitted, the engine posts a JSON snapshot of the run context.
   */
  body_template?: string
  /**
   * When set, the JSON response is stored in
   * `flow_runs.vars[save_response_as]` for downstream conditions.
   */
  save_response_as?: string
  next_node_key: string
}

/** Opens a support ticket for the contact, then advances. */
export interface CreateTicketNodeConfig {
  subject: string
  /** Interpolated; falls back to the last inbound text. */
  message?: string
  next_node_key: string
}

/** Terminal node — no config, just stops the run. */
export type EndNodeConfig = Record<string, never>

/**
 * Total union — every node type the engine understands. Add a type
 * here and TypeScript's exhaustiveness check flags every switch that
 * hasn't handled it.
 */
export type FlowNodeConfig =
  | { node_type: 'start'; config: StartNodeConfig }
  | { node_type: 'send_message'; config: SendMessageNodeConfig }
  | { node_type: 'send_buttons'; config: SendButtonsNodeConfig }
  | { node_type: 'send_list'; config: SendListNodeConfig }
  | { node_type: 'send_media'; config: SendMediaNodeConfig }
  | { node_type: 'send_template'; config: SendTemplateNodeConfig }
  | { node_type: 'collect_input'; config: CollectInputNodeConfig }
  | { node_type: 'condition'; config: ConditionNodeConfig }
  | { node_type: 'set_tag'; config: SetTagNodeConfig }
  | { node_type: 'wait'; config: WaitNodeConfig }
  | { node_type: 'webhook'; config: WebhookNodeConfig }
  | { node_type: 'create_ticket'; config: CreateTicketNodeConfig }
  | { node_type: 'handoff'; config: HandoffNodeConfig }
  | { node_type: 'end'; config: EndNodeConfig }

export type FlowNodeType = FlowNodeConfig['node_type']

/** Every node type, in the order the add-node menu lists them. */
export const FLOW_NODE_TYPES: readonly FlowNodeType[] = [
  'start',
  'send_message',
  'send_buttons',
  'send_list',
  'send_media',
  'send_template',
  'collect_input',
  'condition',
  'set_tag',
  'wait',
  'webhook',
  'create_ticket',
  'handoff',
  'end',
] as const

// ============================================================
// Triggers (matches flows.trigger_type + trigger_config)
// ============================================================

export interface KeywordTriggerConfig {
  /** One or more keywords. Case-insensitive unless told otherwise. */
  keywords: string[]
  match_type?: 'exact' | 'contains'
  case_sensitive?: boolean
}

/** Fires on the contact's first ever inbound message. No knobs. */
export type FirstInboundTriggerConfig = Record<string, never>

/** Fires on every inbound message from a contact not already in a run. */
export type InboundMessageTriggerConfig = Record<string, never>

/** Fires when a contact row is created (inbound WhatsApp or CRM). */
export type NewContactTriggerConfig = Record<string, never>

/**
 * Fires on a wall-clock schedule, evaluated by `/api/flows/cron`.
 * `flows.next_run_at` holds the next due time.
 */
export interface ScheduleTriggerConfig {
  /** Repeat cadence. */
  frequency: 'hourly' | 'daily' | 'weekly'
  /** "HH:mm" in UTC. Ignored for `hourly`. */
  time_of_day?: string
  /** 0 = Sunday … 6 = Saturday. Used by `weekly` only. */
  day_of_week?: number
  /**
   * Which contacts the scheduled run targets. `tagged` requires
   * `tag_id`; `all` fans out across every contact of the workspace.
   */
  audience?: 'all' | 'tagged'
  tag_id?: string
}

export type FlowTriggerType =
  | 'keyword'
  | 'first_inbound_message'
  | 'inbound_message'
  | 'new_contact'
  | 'schedule'
  | 'manual'

/** Every trigger, in the order the trigger picker lists them. */
export const FLOW_TRIGGER_TYPES: readonly FlowTriggerType[] = [
  'inbound_message',
  'first_inbound_message',
  'keyword',
  'new_contact',
  'schedule',
  'manual',
] as const

export type FlowStatus = 'draft' | 'active' | 'archived'

// ============================================================
// DB row shapes (read by the engine via the service-role client)
// ============================================================

export interface FlowRow {
  id: string
  /** Tenancy. The engine looks up active flows by this. */
  business_id: string
  /** Author, for attribution only. */
  created_by: string | null
  name: string
  description: string | null
  status: FlowStatus
  trigger_type: FlowTriggerType
  trigger_config: Record<string, unknown>
  entry_node_key: string | null
  fallback_policy: FlowFallbackPolicy
  execution_count: number
  last_executed_at: string | null
  next_run_at: string | null
  created_at: string
  updated_at: string
}

export interface FlowNodeRow {
  id: string
  flow_id: string
  node_key: string
  node_type: FlowNodeType
  config: Record<string, unknown>
  position_x: number
  position_y: number
  created_at: string
}

export type FlowRunStatus =
  | 'active'
  | 'completed'
  | 'handed_off'
  | 'timed_out'
  | 'failed'

export interface FlowRunRow {
  id: string
  flow_id: string
  business_id: string
  contact_id: string | null
  status: FlowRunStatus
  current_node_key: string | null
  last_prompt_message_id: string | null
  vars: Record<string, unknown>
  reprompt_count: number
  trigger_event: string | null
  started_at: string
  last_advanced_at: string
  ended_at: string | null
  end_reason: string | null
}

export type FlowRunEventType =
  | 'started'
  | 'node_entered'
  | 'message_sent'
  | 'reply_received'
  | 'waiting'
  | 'fallback_fired'
  | 'handoff'
  | 'timeout'
  | 'error'
  | 'completed'

export interface FlowRunEventRow {
  id: string
  flow_run_id: string
  event_type: FlowRunEventType
  node_key: string | null
  payload: Record<string, unknown>
  created_at: string
}

// ============================================================
// Fallback policy (flows.fallback_policy JSONB)
// ============================================================

export interface FlowFallbackPolicy {
  /** What to do when a reply matches no option on the current node. */
  on_unknown_reply: 'reprompt' | 'handoff' | 'ignore'
  /** Reprompts allowed before `on_exhaust` applies. */
  max_reprompts: number
  /** Stale-run sweep cutoff, in hours. */
  on_timeout_hours: number
  /** What happens once max_reprompts is hit. */
  on_exhaust: 'handoff' | 'end'
}

export const DEFAULT_FALLBACK_POLICY: FlowFallbackPolicy = {
  on_unknown_reply: 'reprompt',
  max_reprompts: 2,
  on_timeout_hours: 24,
  on_exhaust: 'handoff',
}

// ============================================================
// Engine input / output
// ============================================================

/**
 * Normalised view of an inbound message. The webhook lifts this out of
 * the raw Meta payload before invoking the runner, keeping the runner
 * free of WhatsApp-API specifics.
 */
export type ParsedInbound =
  | {
      kind: 'text'
      /** The customer's typed message body. */
      text: string
      /** Meta's message id — used for idempotency. */
      wa_message_id: string
    }
  | {
      kind: 'interactive_reply'
      /** reply_id of the tapped button or list row. */
      reply_id: string
      /** Visible title of the tapped option, for logging. */
      reply_title: string
      wa_message_id: string
    }

export interface DispatchInboundInput {
  /** Tenancy key. */
  businessId: string
  contactId: string
  message: ParsedInbound
  /** True when this is the contact's first ever inbound message. */
  isFirstInboundMessage: boolean
}

export type DispatchOutcome =
  | 'advanced'
  | 'started'
  | 'completed'
  | 'handed_off'
  | 'waiting'
  | 'fallback_fired'
  | 'duplicate_inbound_ignored'
  | 'no_match'

export interface DispatchInboundResult {
  /**
   * True iff the runner handled the message — it advanced an existing
   * run or started a new one. The webhook uses this to decide whether
   * the AI auto-reply should also run.
   */
  consumed: boolean
  flow_run_id?: string
  outcome?: DispatchOutcome
}

// ============================================================
// Helpers
// ============================================================

/**
 * Throws a typed compile-time error if a switch over a discriminated
 * union forgets a case. Used in the engine's node-type switch.
 */
export function assertNever(x: never): never {
  throw new Error(`Unhandled flow node type: ${JSON.stringify(x)}`)
}
