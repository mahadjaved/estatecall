import { getNextKeys } from './engine'
import {
  INTERACTIVE_LIMITS,
  type FlowNodeRow,
  type FlowTriggerType,
  type ValidationIssue,
} from './types'

interface FlowInput {
  name: string
  trigger_type: FlowTriggerType
  trigger_config: Record<string, unknown>
  entry_node_id: string | null
}

/**
 * Pre-activation validation.
 *
 * `error` issues block activation; `warning` issues are advisory (unreachable
 * nodes, missing terminal). Runs identically on the client (live feedback in
 * the builder) and the server (authoritative gate in the activate route).
 */
export function validateFlowForActivation(flow: FlowInput, nodes: FlowNodeRow[]): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  if (!flow.name?.trim()) {
    issues.push({ severity: 'error', scope: 'flow', field: 'name', message: 'Flow name is required.' })
  }

  if (flow.trigger_type === 'keyword') {
    const keywords = Array.isArray(flow.trigger_config?.keywords) ? flow.trigger_config.keywords : []
    if (keywords.map(String).map((k) => k.trim()).filter(Boolean).length === 0) {
      issues.push({
        severity: 'error',
        scope: 'trigger',
        field: 'keywords',
        message: 'Keyword flows need at least one trigger keyword.',
      })
    }
  }

  const keys = new Set(nodes.map((n) => n.node_key).filter(Boolean))

  if (nodes.length === 0) {
    issues.push({ severity: 'error', scope: 'flow', message: 'Add at least one node before activating.' })
  }
  if (!flow.entry_node_id) {
    issues.push({ severity: 'error', scope: 'flow', field: 'entry_node_id', message: 'Pick an entry node before activating.' })
  }
  if (flow.entry_node_id && !keys.has(flow.entry_node_id)) {
    issues.push({
      severity: 'error',
      scope: 'flow',
      field: 'entry_node_id',
      message: `Entry node "${flow.entry_node_id}" does not exist.`,
    })
  }

  const seen = new Set<string>()
  for (const node of nodes) {
    if (!node.node_key?.trim()) {
      issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'node_key', message: 'Node key is required.' })
    }
    if (seen.has(node.node_key)) {
      issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'node_key', message: `Duplicate node key "${node.node_key}".` })
    }
    seen.add(node.node_key)
    issues.push(...validateNode(node, keys))
  }

  // Reachability from the entry node.
  const reachable = new Set<string>()
  if (flow.entry_node_id && keys.has(flow.entry_node_id)) walk(flow.entry_node_id, nodes, reachable)

  for (const node of nodes) {
    if (flow.entry_node_id && !reachable.has(node.node_key)) {
      issues.push({ severity: 'warning', scope: 'node', node_key: node.node_key, message: 'This node is unreachable from the entry node.' })
    }
  }

  // A flow with no terminal node leaves runs open until they time out.
  if (nodes.length > 0 && !nodes.some((n) => n.node_type === 'end' || n.node_type === 'handoff')) {
    issues.push({
      severity: 'warning',
      scope: 'flow',
      message: 'This flow has no End or Handoff node — runs will stay open until they time out.',
    })
  }

  return issues
}

function walk(key: string, nodes: FlowNodeRow[], seen: Set<string>) {
  if (seen.has(key)) return
  seen.add(key)
  const node = nodes.find((n) => n.node_key === key)
  if (!node) return
  for (const next of getNextKeys(node)) walk(next, nodes, seen)
}

function requireNext(node: FlowNodeRow, keys: Set<string>, field = 'next_node_key'): ValidationIssue[] {
  const next = String((node.config as any)?.[field] || '')
  if (!next) return [{ severity: 'error', scope: 'node', node_key: node.node_key, field, message: 'Choose the next node.' }]
  if (!keys.has(next)) return [{ severity: 'error', scope: 'node', node_key: node.node_key, field, message: `Next node "${next}" does not exist.` }]
  return []
}

function validateNode(node: FlowNodeRow, keys: Set<string>): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const cfg = (node.config || {}) as any
  const err = (field: string, message: string) =>
    issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field, message })

  switch (node.node_type) {
    case 'send_message': {
      if (!String(cfg.text || '').trim()) err('text', 'Message text is required.')
      issues.push(...requireNext(node, keys))
      break
    }

    case 'send_buttons': {
      if (!String(cfg.text || '').trim()) err('text', 'Message text is required.')
      const buttons = Array.isArray(cfg.buttons) ? cfg.buttons : []
      if (buttons.length === 0) err('buttons', 'Add at least one button.')
      if (buttons.length > INTERACTIVE_LIMITS.buttons.maxButtons) {
        err('buttons', 'WhatsApp allows a maximum of 3 buttons.')
      }
      const ids = new Set<string>()
      buttons.forEach((button: any, index: number) => {
        if (!button?.title) err(`buttons.${index}.title`, 'Button title is required.')
        if (String(button?.title || '').length > INTERACTIVE_LIMITS.buttons.titleMax) {
          err(`buttons.${index}.title`, 'Button titles must be 20 characters or less.')
        }
        if (!button?.reply_id) err(`buttons.${index}.reply_id`, 'Button needs a reply id.')
        else if (ids.has(button.reply_id)) err(`buttons.${index}.reply_id`, 'Button reply ids must be unique.')
        ids.add(button?.reply_id)
        if (!button?.next_node_key || !keys.has(String(button.next_node_key))) {
          err(`buttons.${index}.next_node_key`, 'Choose a valid target for this button.')
        }
      })
      break
    }

    case 'send_list': {
      if (!String(cfg.text || '').trim()) err('text', 'Message text is required.')
      const sections = Array.isArray(cfg.sections) ? cfg.sections : []
      const rows = sections.flatMap((s: any) => (Array.isArray(s?.rows) ? s.rows : []))

      if (!cfg.button_label) err('button_label', 'List button label is required.')
      if (String(cfg.button_label || '').length > INTERACTIVE_LIMITS.list.buttonLabelMax) {
        err('button_label', 'List button labels must be 20 characters or less.')
      }
      if (rows.length === 0) err('sections', 'Add at least one list row.')
      if (rows.length > INTERACTIVE_LIMITS.list.maxRows) {
        err('sections', 'WhatsApp lists are limited to 10 rows in total.')
      }

      const ids = new Set<string>()
      rows.forEach((row: any, index: number) => {
        if (!row?.title) err(`rows.${index}.title`, 'Row title is required.')
        if (String(row?.title || '').length > INTERACTIVE_LIMITS.list.rowTitleMax) {
          err(`rows.${index}.title`, 'Row titles must be 24 characters or less.')
        }
        if (!row?.reply_id) err(`rows.${index}.reply_id`, 'Row needs a reply id.')
        else if (ids.has(row.reply_id)) err(`rows.${index}.reply_id`, 'Row reply ids must be unique.')
        ids.add(row?.reply_id)
        if (!row?.next_node_key || !keys.has(String(row.next_node_key))) {
          err(`rows.${index}.next_node_key`, 'Choose a valid target for this row.')
        }
      })
      break
    }

    case 'send_media': {
      if (!String(cfg.media_url || '').trim()) err('media_url', 'Media URL is required.')
      else if (!/^https?:\/\//i.test(String(cfg.media_url))) {
        err('media_url', 'Media URL must be an absolute http(s) link Meta can fetch.')
      }
      if (!['image', 'video', 'document'].includes(String(cfg.media_type))) {
        err('media_type', 'Choose image, video, or document.')
      }
      issues.push(...requireNext(node, keys))
      break
    }

    case 'collect_input': {
      if (!String(cfg.prompt || '').trim()) err('prompt', 'Prompt text is required.')
      if (!String(cfg.variable_name || '').trim()) err('variable_name', 'Give the answer a variable name.')
      else if (!/^[a-z_][a-z0-9_]*$/i.test(String(cfg.variable_name))) {
        err('variable_name', 'Variable names may only contain letters, numbers, and underscores.')
      }
      issues.push(...requireNext(node, keys))
      break
    }

    case 'condition': {
      if (!String(cfg.variable_name || '').trim()) err('variable_name', 'Choose what to check.')
      const needsValue = ['equals', 'contains', 'gt', 'lt'].includes(String(cfg.operator))
      if (needsValue && !String(cfg.value ?? '').trim()) {
        err('value', 'This operator needs a value to compare against.')
      }
      issues.push(...requireNext(node, keys, 'true_node_key'))
      issues.push(...requireNext(node, keys, 'false_node_key'))
      break
    }

    case 'set_tag': {
      if (!String(cfg.tag || '').trim()) err('tag', 'Tag name is required.')
      issues.push(...requireNext(node, keys))
      break
    }

    case 'delay': {
      const minutes = Number(cfg.minutes)
      if (!Number.isFinite(minutes) || minutes < 1) err('minutes', 'Delay must be at least 1 minute.')
      issues.push(...requireNext(node, keys))
      break
    }

    case 'handoff':
    case 'end':
    case 'start':
    default:
      break
  }

  return issues
}
