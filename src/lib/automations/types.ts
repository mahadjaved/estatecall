/**
 * Automations — shared types.
 *
 * The model is ported from wacrm (trigger → ordered steps → logs, with a
 * `wait` step that parks the run in a queue) and adapted to EstateCall's
 * business_id tenancy and its WhatsApp/CRM tables.
 */

export type AutomationTriggerType =
  /** Every inbound WhatsApp message. */
  | 'new_message_received'
  /** The contact's first-ever inbound message. */
  | 'first_inbound_message'
  /** Inbound text matches one of the configured keywords. */
  | 'keyword_match'
  /** The webhook just created the contact row. */
  | 'new_contact_created'
  /** A conversation was assigned to a teammate from the inbox. */
  | 'conversation_assigned'
  /** A tag was attached to the contact (manually or by another automation). */
  | 'tag_added'
  /** A viewing/appointment was booked for this contact's phone number. */
  | 'appointment_booked'
  /** The AI assistant handed the conversation over to a human. */
  | 'ai_handoff'

export type AutomationStepType =
  | 'send_message'
  | 'send_template'
  | 'add_tag'
  | 'remove_tag'
  | 'assign_conversation'
  | 'update_contact_field'
  | 'update_lead_status'
  | 'set_conversation_status'
  | 'pause_ai'
  | 'resume_ai'
  | 'notify_team'
  | 'wait'
  | 'condition'
  | 'send_webhook'

export type AutomationLogStatus = 'success' | 'partial' | 'failed'

/* ------------------------------------------------------------------ */
/* Trigger configs                                                     */
/* ------------------------------------------------------------------ */

export interface KeywordMatchTriggerConfig {
  keywords: string[]
  match_type?: 'exact' | 'contains'
  case_sensitive?: boolean
}

export interface TagTriggerConfig {
  tag_id: string
}

export type AutomationTriggerConfig = Record<string, unknown>

/* ------------------------------------------------------------------ */
/* Step configs                                                        */
/* ------------------------------------------------------------------ */

export interface SendMessageStepConfig {
  text: string
}

export interface SendTemplateStepConfig {
  template_name: string
  language?: string
  /** Positional {{1}}, {{2}} … body parameters. */
  parameters?: string[]
}

export interface TagStepConfig {
  tag_id: string
}

export interface AssignConversationStepConfig {
  /** `owner` assigns to the business owner; `specific` uses agent_id. */
  mode: 'owner' | 'specific' | 'unassign'
  agent_id?: string
}

export interface UpdateContactFieldStepConfig {
  /** `name` | `email` | `company`, or `custom:<custom_field_id>`. */
  field: string
  value: string
}

export interface UpdateLeadStatusStepConfig {
  status: 'new' | 'contacted' | 'qualified' | 'converted' | 'lost'
}

export interface SetConversationStatusStepConfig {
  status: 'open' | 'pending' | 'closed'
}

export interface NotifyTeamStepConfig {
  title: string
  description?: string
}

export interface WaitStepConfig {
  amount: number
  unit: 'minutes' | 'hours' | 'days'
}

export type ConditionSubject =
  | 'contact_field'
  | 'tag_presence'
  | 'message_content'
  | 'time_of_day'
  | 'conversation_status'

export interface ConditionStepConfig {
  subject: ConditionSubject
  /** Field name, tag id, substring, or "HH:mm-HH:mm" depending on subject. */
  operand?: string
  /** Comparison value for contact_field / conversation_status. */
  value?: string
}

export interface SendWebhookStepConfig {
  url: string
  headers?: Record<string, string>
  body_template?: string
}

export type AutomationStepConfig = Record<string, unknown>

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

export interface Automation {
  id: string
  business_id: string
  created_by: string | null
  name: string
  description: string | null
  trigger_type: AutomationTriggerType
  trigger_config: AutomationTriggerConfig
  is_active: boolean
  stop_ai_reply: boolean
  execution_count: number
  last_executed_at: string | null
  created_at: string
  updated_at: string
}

export interface AutomationStep {
  id: string
  automation_id: string
  parent_step_id: string | null
  branch: 'yes' | 'no' | null
  step_type: AutomationStepType
  step_config: AutomationStepConfig
  position: number
  created_at?: string
}

export interface AutomationLogStepResult {
  step_id: string
  step_type: string
  status: 'success' | 'failed'
  detail: string
}

export interface AutomationLog {
  id: string
  automation_id: string
  business_id: string
  contact_id: string | null
  trigger_event: string
  steps_executed: AutomationLogStepResult[]
  status: AutomationLogStatus
  error_message: string | null
  created_at: string
}

/* ------------------------------------------------------------------ */
/* Builder shapes (nested tree, what the UI posts and reads)           */
/* ------------------------------------------------------------------ */

export interface BuilderStepInput {
  id?: string
  step_type: AutomationStepType | string
  step_config: Record<string, unknown>
  branches?: { yes?: BuilderStepInput[]; no?: BuilderStepInput[] }
  /** Flat form used by template seeds. */
  branch?: 'yes' | 'no' | null
  parent_index?: number | null
}

export interface BuilderStepNode {
  id: string
  step_type: AutomationStepType
  step_config: Record<string, unknown>
  branches: { yes: BuilderStepNode[]; no: BuilderStepNode[] }
}

export interface AutomationWithSteps extends Automation {
  steps: BuilderStepNode[]
}
