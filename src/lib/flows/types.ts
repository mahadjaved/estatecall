/**
 * Flow runtime types.
 *
 * Mirrors the Supabase schema in `add_flows_and_team.sql` plus
 * `upgrade_flows_engine.sql`, and the config shapes the engine typechecks
 * against.
 *
 * Design notes carried over from wacrm:
 *   - Edges live INSIDE node configs (each button/row carries its own
 *     `next_node_key`). The DB doesn't model edges, so the validator is what
 *     catches dangling references at save time.
 *   - `next_node_key` refers to `flow_nodes.node_key` — a stable author-facing
 *     string, not a UUID — so a flow can be cloned or templated without
 *     rewriting every reference inside JSONB.
 */

export type FlowStatus = 'draft' | 'active' | 'archived'
export type FlowTriggerType = 'keyword' | 'first_inbound_message' | 'manual'

export type FlowNodeType =
  | 'start'
  | 'send_message'
  | 'send_buttons'
  | 'send_list'
  | 'send_media'
  | 'collect_input'
  | 'condition'
  | 'set_tag'
  | 'delay'
  | 'handoff'
  | 'end'

export type FlowRunStatus =
  | 'active'
  | 'completed'
  | 'handed_off'
  | 'timed_out'
  | 'paused_by_agent'
  | 'failed'

export type FlowEventType =
  | 'started'
  | 'node_entered'
  | 'message_sent'
  | 'reply_received'
  | 'fallback_fired'
  | 'handoff'
  | 'timeout'
  | 'error'
  | 'completed'

/* ------------------------------------------------------------------ */
/* Node configs                                                        */
/* ------------------------------------------------------------------ */

export interface SendMessageNodeConfig {
  /** Supports {{vars.x}} and {{contact.name}} interpolation. */
  text: string
  next_node_key: string
}

export interface SendButtonsNodeConfig {
  text: string
  header_text?: string
  footer_text?: string
  /** 1–3 buttons; Meta's cap is enforced at send time and by the validator. */
  buttons: Array<{ reply_id: string; title: string; next_node_key: string }>
}

export interface SendListNodeConfig {
  text: string
  button_label: string
  header_text?: string
  footer_text?: string
  /** 1–10 rows TOTAL across all sections. */
  sections: Array<{
    title?: string
    rows: Array<{ reply_id: string; title: string; description?: string; next_node_key: string }>
  }>
}

export interface SendMediaNodeConfig {
  media_type: 'image' | 'video' | 'document'
  media_url: string
  caption?: string
  /** Shown to the recipient for documents only. */
  filename?: string
  next_node_key: string
}

export interface CollectInputNodeConfig {
  prompt: string
  /** Key the reply is stored under in `flow_runs.vars`. */
  variable_name: string
  /** Optional shape check applied to the reply before advancing. */
  validation?: 'any' | 'email' | 'phone' | 'number'
  next_node_key: string
}

export interface ConditionNodeConfig {
  /** What to test: a collected variable, a contact tag, or a contact field. */
  subject?: 'variable' | 'tag' | 'contact_field'
  variable_name: string
  operator: 'equals' | 'contains' | 'present' | 'absent' | 'gt' | 'lt'
  value?: string
  true_node_key: string
  false_node_key: string
}

export interface SetTagNodeConfig {
  action: 'add' | 'remove'
  tag: string
  next_node_key: string
}

export interface DelayNodeConfig {
  /** Wait before continuing. Resumed by the flows cron sweep. */
  minutes: number
  next_node_key: string
}

export interface HandoffNodeConfig {
  /** Optional message sent to the customer before pausing the bot. */
  message?: string
  /** Internal note recorded on the run event. */
  note?: string
}

export interface EndNodeConfig {
  message?: string
}

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

export interface FlowFallbackPolicy {
  on_unknown_reply: 'reprompt' | 'handoff' | 'end'
  max_reprompts: number
  on_timeout_hours: number
  on_exhaust: 'handoff' | 'end'
}

export const DEFAULT_FALLBACK_POLICY: FlowFallbackPolicy = {
  on_unknown_reply: 'reprompt',
  max_reprompts: 2,
  on_timeout_hours: 24,
  on_exhaust: 'handoff',
}

export interface FlowRow {
  id: string
  business_id: string
  created_by: string | null
  name: string
  description: string | null
  status: FlowStatus
  trigger_type: FlowTriggerType
  trigger_config: Record<string, unknown>
  entry_node_id: string | null
  fallback_policy: Record<string, unknown>
  execution_count: number
  last_executed_at: string | null
  created_at: string
  updated_at: string
}

export interface FlowNodeRow {
  id?: string
  flow_id?: string
  node_key: string
  node_type: FlowNodeType
  config: Record<string, unknown>
  position_x?: number
  position_y?: number
  created_at?: string
}

export interface FlowRunRow {
  id: string
  flow_id: string
  business_id: string
  contact_id: string | null
  status: FlowRunStatus
  current_node_key: string | null
  vars: Record<string, unknown>
  reprompt_count: number
  resume_at?: string | null
  started_at: string
  last_advanced_at: string
  ended_at: string | null
  end_reason: string | null
}

export interface FlowRunEventRow {
  id: string
  flow_run_id: string
  event_type: FlowEventType
  node_key: string | null
  payload: Record<string, unknown>
  created_at: string
}

export interface KeywordTriggerConfig {
  keywords?: string[]
  match_type?: 'contains' | 'exact'
  case_sensitive?: boolean
}

export interface FlowTemplate {
  slug: string
  name: string
  description: string
  icon: 'MessageSquare' | 'HelpCircle' | 'UserPlus' | 'CalendarCheck' | 'Home'
  trigger_type: FlowTriggerType
  trigger_config: Record<string, unknown>
  entry_node_id: string
  nodes: FlowNodeRow[]
}

export interface ValidationIssue {
  severity: 'error' | 'warning'
  scope: 'flow' | 'trigger' | 'node'
  node_key?: string
  field?: string
  message: string
}

/* ------------------------------------------------------------------ */
/* Inbound dispatch                                                    */
/* ------------------------------------------------------------------ */

/** Normalized inbound message the engine reasons about. */
export interface ParsedInbound {
  kind: 'text' | 'interactive'
  /** Free text, or the visible title of the tapped button/row. */
  text: string
  /** Stable id of the tapped button/row — only set for `interactive`. */
  replyId?: string
  metaMessageId: string
}

export interface DispatchResult {
  handled: boolean
  reason:
    | 'advanced'
    | 'started'
    | 'no_match'
    | 'duplicate'
    | 'bot_paused'
    | 'not_configured'
    | 'error'
  flowId?: string
  runId?: string
}

export const INTERACTIVE_LIMITS = {
  buttons: { maxButtons: 3, titleMax: 20 },
  list: { maxRows: 10, rowTitleMax: 24, buttonLabelMax: 20 },
}

/** Node types that continue on their own without waiting for the customer. */
export function isAutoAdvancing(type: FlowNodeType): boolean {
  return type === 'start' || type === 'send_message' || type === 'send_media' || type === 'condition' || type === 'set_tag'
}

/** Node types that send a prompt and then wait for a reply. */
export function isSuspending(type: FlowNodeType): boolean {
  return type === 'send_buttons' || type === 'send_list' || type === 'collect_input'
}

/** Node types that finish the run. */
export function isTerminal(type: FlowNodeType): boolean {
  return type === 'handoff' || type === 'end'
}
