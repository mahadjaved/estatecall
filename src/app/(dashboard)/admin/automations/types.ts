import type { Automation, AutomationLog, BuilderStepNode } from '@/lib/automations/types'

export type { Automation, AutomationLog, BuilderStepNode }

export interface RunStat {
  failed: number
  lastStatus: string | null
}

export interface TagRef {
  id: string
  name: string
  color: string
}

export interface CustomFieldRef {
  id: string
  name: string
  field_type: string
}

/** Builder-local step: same shape as the API tree plus a client id. */
export interface DraftStep {
  cid: string
  step_type: string
  step_config: Record<string, unknown>
  branches: { yes: DraftStep[]; no: DraftStep[] }
}

export interface DraftAutomation {
  id?: string
  name: string
  description: string
  trigger_type: string
  trigger_config: Record<string, unknown>
  is_active: boolean
  stop_ai_reply: boolean
  steps: DraftStep[]
}
