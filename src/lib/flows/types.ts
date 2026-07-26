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
  | 'handoff'
  | 'end'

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

export interface FlowTemplate {
  slug: string
  name: string
  description: string
  icon: 'MessageSquare' | 'HelpCircle' | 'UserPlus'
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

export const INTERACTIVE_LIMITS = {
  buttons: { maxButtons: 3, titleMax: 20 },
  list: { maxRows: 10, rowTitleMax: 24, buttonLabelMax: 20 },
}
