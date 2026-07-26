import { INTERACTIVE_LIMITS, type FlowNodeRow, type FlowTriggerType, type ValidationIssue } from './types'

interface FlowInput {
  name: string
  trigger_type: FlowTriggerType
  trigger_config: Record<string, unknown>
  entry_node_id: string | null
}

export function validateFlowForActivation(flow: FlowInput, nodes: FlowNodeRow[]): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!flow.name?.trim()) issues.push({ severity: 'error', scope: 'flow', field: 'name', message: 'Flow name is required.' })

  if (flow.trigger_type === 'keyword') {
    const keywords = Array.isArray(flow.trigger_config?.keywords) ? flow.trigger_config.keywords : []
    if (keywords.map(String).filter(Boolean).length === 0) {
      issues.push({ severity: 'error', scope: 'trigger', field: 'keywords', message: 'Keyword flows need at least one trigger keyword.' })
    }
  }

  const keys = new Set(nodes.map((n) => n.node_key).filter(Boolean))
  if (nodes.length === 0) issues.push({ severity: 'error', scope: 'flow', message: 'Add at least one node before activating.' })
  if (!flow.entry_node_id) issues.push({ severity: 'error', scope: 'flow', field: 'entry_node_id', message: 'Pick an entry node before activating.' })
  if (flow.entry_node_id && !keys.has(flow.entry_node_id)) {
    issues.push({ severity: 'error', scope: 'flow', field: 'entry_node_id', message: `Entry node "${flow.entry_node_id}" does not exist.` })
  }

  const seen = new Set<string>()
  for (const node of nodes) {
    if (!node.node_key.trim()) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'node_key', message: 'Node key is required.' })
    if (seen.has(node.node_key)) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'node_key', message: `Duplicate node key "${node.node_key}".` })
    seen.add(node.node_key)
    issues.push(...validateNode(node, keys))
  }

  const reachable = new Set<string>()
  if (flow.entry_node_id && keys.has(flow.entry_node_id)) walk(flow.entry_node_id, nodes, reachable)
  for (const node of nodes) {
    if (flow.entry_node_id && !reachable.has(node.node_key)) {
      issues.push({ severity: 'warning', scope: 'node', node_key: node.node_key, message: 'This node is unreachable from the entry node.' })
    }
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
  const next = String(node.config?.[field] || '')
  if (!next) return [{ severity: 'error', scope: 'node', node_key: node.node_key, field, message: 'Choose the next node.' }]
  if (!keys.has(next)) return [{ severity: 'error', scope: 'node', node_key: node.node_key, field, message: `Next node "${next}" does not exist.` }]
  return []
}

function validateNode(node: FlowNodeRow, keys: Set<string>): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const cfg = node.config || {}
  const text = String(cfg.text || cfg.prompt || cfg.message || '')

  if (['send_message', 'send_buttons', 'send_list', 'collect_input', 'handoff'].includes(node.node_type) && !text.trim()) {
    issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'text', message: 'Message text is required.' })
  }

  if (node.node_type === 'send_message' || node.node_type === 'collect_input' || node.node_type === 'send_media') {
    issues.push(...requireNext(node, keys))
  }

  if (node.node_type === 'send_buttons') {
    const buttons = Array.isArray(cfg.buttons) ? cfg.buttons : []
    if (buttons.length === 0) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'buttons', message: 'Add at least one button.' })
    if (buttons.length > INTERACTIVE_LIMITS.buttons.maxButtons) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'buttons', message: 'WhatsApp buttons are limited to 3 options.' })
    buttons.forEach((button: any, index: number) => {
      if (!button.title) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: `buttons.${index}.title`, message: 'Button title is required.' })
      if (String(button.title || '').length > INTERACTIVE_LIMITS.buttons.titleMax) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: `buttons.${index}.title`, message: 'Button titles must be 20 characters or less.' })
      if (!button.next_node_key || !keys.has(String(button.next_node_key))) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: `buttons.${index}.next_node_key`, message: 'Choose a valid target for this button.' })
    })
  }

  if (node.node_type === 'send_list') {
    const sections = Array.isArray(cfg.sections) ? cfg.sections : []
    const rows = sections.flatMap((s: any) => (Array.isArray(s.rows) ? s.rows : []))
    if (!cfg.button_label) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'button_label', message: 'List button label is required.' })
    if (String(cfg.button_label || '').length > INTERACTIVE_LIMITS.list.buttonLabelMax) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'button_label', message: 'List button labels must be 20 characters or less.' })
    if (rows.length === 0) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'sections', message: 'Add at least one list row.' })
    if (rows.length > INTERACTIVE_LIMITS.list.maxRows) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: 'sections', message: 'WhatsApp lists are limited to 10 rows.' })
    rows.forEach((row: any, index: number) => {
      if (!row.title) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: `rows.${index}.title`, message: 'Row title is required.' })
      if (String(row.title || '').length > INTERACTIVE_LIMITS.list.rowTitleMax) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: `rows.${index}.title`, message: 'Row titles must be 24 characters or less.' })
      if (!row.next_node_key || !keys.has(String(row.next_node_key))) issues.push({ severity: 'error', scope: 'node', node_key: node.node_key, field: `rows.${index}.next_node_key`, message: 'Choose a valid target for this row.' })
    })
  }

  if (node.node_type === 'condition') {
    issues.push(...requireNext(node, keys, 'true_node_key'))
    issues.push(...requireNext(node, keys, 'false_node_key'))
  }

  if (node.node_type === 'set_tag') issues.push(...requireNext(node, keys))
  return issues
}

export function getNextKeys(node: FlowNodeRow): string[] {
  const cfg: any = node.config || {}
  switch (node.node_type) {
    case 'send_message':
    case 'collect_input':
    case 'send_media':
    case 'set_tag':
      return cfg.next_node_key ? [String(cfg.next_node_key)] : []
    case 'condition':
      return [cfg.true_node_key, cfg.false_node_key].filter(Boolean).map(String)
    case 'send_buttons':
      return (Array.isArray(cfg.buttons) ? cfg.buttons : []).map((b: any) => b.next_node_key).filter(Boolean).map(String)
    case 'send_list':
      return (Array.isArray(cfg.sections) ? cfg.sections : []).flatMap((s: any) => Array.isArray(s.rows) ? s.rows : []).map((r: any) => r.next_node_key).filter(Boolean).map(String)
    default:
      return []
  }
}
