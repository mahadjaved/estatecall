/**
 * Pre-flight validation, run before an automation is allowed to go live.
 *
 * Activating a broken rule (e.g. an `add_tag` step with no tag) otherwise
 * succeeds silently and every trigger produces a failed log row. These
 * checks mirror the runtime guards in engine.ts, enforced one step earlier
 * so problems surface at save time. Drafts (is_active = false) are allowed
 * to be incomplete.
 */

import type { AutomationTriggerType, BuilderStepInput } from './types'

export interface ValidationIssue {
  /** Dot-path the builder can use to highlight the offending field. */
  path: string
  message: string
}

const WAIT_UNITS = ['minutes', 'hours', 'days']
const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'converted', 'lost']
const CONVERSATION_STATUSES = ['open', 'pending', 'closed']

function nonEmpty(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0
}

export function validateStepsForActivation(steps: BuilderStepInput[]): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!Array.isArray(steps) || steps.length === 0) {
    issues.push({ path: 'steps', message: 'An active automation needs at least one step.' })
    return issues
  }
  walk(steps, '', issues)
  return issues
}

function walk(steps: BuilderStepInput[], prefix: string, issues: ValidationIssue[]) {
  steps.forEach((step, i) => {
    const path = `${prefix}steps[${i}]`
    validateOne(step, path, issues)
    if (step.step_type === 'condition' && step.branches) {
      const yes = step.branches.yes ?? []
      const no = step.branches.no ?? []
      if (yes.length === 0 && no.length === 0) {
        issues.push({ path: `${path}.branches`, message: 'An If / else step needs at least one step in a branch.' })
      }
      walk(yes, `${path}.yes.`, issues)
      walk(no, `${path}.no.`, issues)
    }
  })
}

function validateOne(step: BuilderStepInput, path: string, issues: ValidationIssue[]) {
  const c = step.step_config ?? {}

  switch (step.step_type) {
    case 'send_message':
      if (!nonEmpty(c.text)) issues.push({ path: `${path}.text`, message: 'Message text is required.' })
      else if (String(c.text).length > 4000)
        issues.push({ path: `${path}.text`, message: 'Message text must be 4000 characters or fewer.' })
      break

    case 'send_template':
      if (!nonEmpty(c.template_name))
        issues.push({ path: `${path}.template_name`, message: 'Template name is required.' })
      break

    case 'add_tag':
    case 'remove_tag':
      if (!nonEmpty(c.tag_id)) issues.push({ path: `${path}.tag_id`, message: 'Pick a tag.' })
      break

    case 'assign_conversation':
      if (c.mode === 'specific' && !nonEmpty(c.agent_id))
        issues.push({ path: `${path}.agent_id`, message: 'Pick a team member to assign to.' })
      break

    case 'update_contact_field':
      if (!nonEmpty(c.field)) issues.push({ path: `${path}.field`, message: 'Pick a field to update.' })
      if (!nonEmpty(c.value)) issues.push({ path: `${path}.value`, message: 'A value is required.' })
      break

    case 'update_lead_status':
      if (!LEAD_STATUSES.includes(String(c.status)))
        issues.push({ path: `${path}.status`, message: 'Pick a valid lead status.' })
      break

    case 'set_conversation_status':
      if (!CONVERSATION_STATUSES.includes(String(c.status)))
        issues.push({ path: `${path}.status`, message: 'Pick open, pending, or closed.' })
      break

    case 'notify_team':
      if (!nonEmpty(c.title)) issues.push({ path: `${path}.title`, message: 'Notification title is required.' })
      break

    case 'pause_ai':
    case 'resume_ai':
      break

    case 'wait':
      if (typeof c.amount !== 'number' || !Number.isFinite(c.amount) || c.amount <= 0)
        issues.push({ path: `${path}.amount`, message: 'Wait amount must be greater than 0.' })
      if (!WAIT_UNITS.includes(String(c.unit)))
        issues.push({ path: `${path}.unit`, message: 'Wait unit must be minutes, hours, or days.' })
      break

    case 'condition':
      if (!nonEmpty(c.subject)) issues.push({ path: `${path}.subject`, message: 'Pick what to check.' })
      if (c.subject === 'time_of_day') {
        if (!/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(String(c.operand ?? '')))
          issues.push({ path: `${path}.operand`, message: 'Use a time window like 18:00-09:00.' })
      } else if (c.subject === 'tag_presence' || c.subject === 'contact_field') {
        if (!nonEmpty(c.operand))
          issues.push({ path: `${path}.operand`, message: 'This condition needs a target.' })
      } else if (c.subject === 'message_content' || c.subject === 'conversation_status') {
        if (!nonEmpty(c.value))
          issues.push({ path: `${path}.value`, message: 'This condition needs a value to compare.' })
      }
      break

    case 'send_webhook': {
      if (!nonEmpty(c.url)) {
        issues.push({ path: `${path}.url`, message: 'Webhook URL is required.' })
        break
      }
      try {
        const u = new URL(String(c.url))
        if (u.protocol !== 'http:' && u.protocol !== 'https:')
          issues.push({ path: `${path}.url`, message: 'Webhook URL must use http or https.' })
      } catch {
        issues.push({ path: `${path}.url`, message: 'Webhook URL is not a valid URL.' })
      }
      break
    }

    default:
      issues.push({ path, message: `Unknown step type: ${step.step_type}` })
  }
}

export function validateTriggerForActivation(
  triggerType: AutomationTriggerType | string,
  triggerConfig: unknown
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const cfg = (triggerConfig ?? {}) as Record<string, unknown>

  if (triggerType === 'keyword_match') {
    const keywords = cfg.keywords
    if (!Array.isArray(keywords) || keywords.length === 0) {
      issues.push({ path: 'trigger.keywords', message: 'Add at least one keyword.' })
    } else if (keywords.some((k) => typeof k !== 'string' || k.trim() === '')) {
      issues.push({ path: 'trigger.keywords', message: 'Keywords cannot be empty.' })
    }
    if (cfg.match_type != null && cfg.match_type !== 'exact' && cfg.match_type !== 'contains') {
      issues.push({ path: 'trigger.match_type', message: 'Match type must be "exact" or "contains".' })
    }
  }

  if (triggerType === 'tag_added' && !nonEmpty(cfg.tag_id)) {
    issues.push({ path: 'trigger.tag_id', message: 'Pick the tag that should start this automation.' })
  }

  return issues
}
