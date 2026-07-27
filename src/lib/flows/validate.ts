/**
 * Save-time / activation-time validation for a flow graph.
 *
 * Ported from wacrm's `src/lib/flows/validate.ts` (with the extra node
 * types this port adds).
 *
 * Why activation-time and not runtime-only: activating a broken flow
 * used to succeed silently, and every trigger then produced a failed
 * run with a cryptic error the author only saw if they opened the run
 * log. The API refuses activation with these issues instead, and the
 * builder renders them in a validation panel while editing.
 *
 * The rules mirror the runtime checks in `engine.ts`; they are the same
 * invariants, enforced one step earlier.
 */

import type { FlowNodeType, FlowTriggerType } from './types'

export interface ValidationIssue {
  /** 'flow' | 'trigger' | the node_key the issue belongs to. */
  scope: string
  /** Dot-path stable enough for the UI to highlight a field. */
  path: string
  message: string
  severity: 'error' | 'warning'
}

export interface ValidatableNode {
  node_key: string
  node_type: FlowNodeType
  config: Record<string, unknown>
}

export interface ValidatableFlow {
  name?: string
  trigger_type: FlowTriggerType | string
  trigger_config?: Record<string, unknown>
  entry_node_key?: string | null
  nodes: ValidatableNode[]
}

function nonEmpty(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0
}

function isNodeKey(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0
}

/**
 * Every issue that must be clear before a flow can go active.
 * Returns `[]` for a valid flow. Drafts may save with issues.
 */
export function validateFlow(flow: ValidatableFlow): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const keys = new Set(flow.nodes.map((n) => n.node_key))

  if (!nonEmpty(flow.name)) {
    issues.push({ scope: 'flow', path: 'name', message: 'Flow name is required', severity: 'error' })
  }

  if (flow.nodes.length === 0) {
    issues.push({
      scope: 'flow',
      path: 'nodes',
      message: 'An active flow needs at least one node',
      severity: 'error',
    })
  }

  // ---- entry node ------------------------------------------------
  if (!isNodeKey(flow.entry_node_key)) {
    issues.push({
      scope: 'flow',
      path: 'entry_node_key',
      message: 'Pick an entry node — the flow has no starting point',
      severity: 'error',
    })
  } else if (!keys.has(flow.entry_node_key)) {
    issues.push({
      scope: 'flow',
      path: 'entry_node_key',
      message: `Entry node "${flow.entry_node_key}" does not exist`,
      severity: 'error',
    })
  }

  // ---- duplicate keys --------------------------------------------
  const seen = new Set<string>()
  for (const node of flow.nodes) {
    if (seen.has(node.node_key)) {
      issues.push({
        scope: node.node_key,
        path: 'node_key',
        message: `Duplicate node key "${node.node_key}"`,
        severity: 'error',
      })
    }
    seen.add(node.node_key)
  }

  issues.push(...validateTrigger(flow.trigger_type, flow.trigger_config ?? {}))

  for (const node of flow.nodes) {
    issues.push(...validateNode(node, keys))
  }

  // ---- unreachable nodes (warning, not an error) ------------------
  if (isNodeKey(flow.entry_node_key) && keys.has(flow.entry_node_key)) {
    const reachable = reachableFrom(flow.nodes, flow.entry_node_key)
    for (const node of flow.nodes) {
      if (!reachable.has(node.node_key)) {
        issues.push({
          scope: node.node_key,
          path: 'reachability',
          message: 'This node cannot be reached from the entry node',
          severity: 'warning',
        })
      }
    }
  }

  return issues
}

/** Node keys reachable from `entry`, following every outgoing edge. */
export function reachableFrom(nodes: ValidatableNode[], entry: string): Set<string> {
  const byKey = new Map(nodes.map((n) => [n.node_key, n]))
  const seen = new Set<string>()
  const queue = [entry]

  while (queue.length > 0) {
    const key = queue.shift()!
    if (seen.has(key)) continue
    seen.add(key)
    const node = byKey.get(key)
    if (!node) continue
    for (const target of outgoingTargets(node)) {
      if (target && !seen.has(target)) queue.push(target)
    }
  }
  return seen
}

/** Every node_key this node points at, across all its outgoing slots. */
export function outgoingTargets(node: ValidatableNode): string[] {
  const cfg = node.config ?? {}
  switch (node.node_type) {
    case 'condition': {
      const c = cfg as { true_next?: string; false_next?: string }
      return [c.true_next, c.false_next].filter(isNodeKey)
    }
    case 'send_buttons': {
      const buttons = Array.isArray((cfg as { buttons?: unknown }).buttons)
        ? ((cfg as { buttons: Array<Record<string, unknown>> }).buttons)
        : []
      return buttons.map((b) => b.next_node_key).filter(isNodeKey)
    }
    case 'send_list': {
      const sections = Array.isArray((cfg as { sections?: unknown }).sections)
        ? ((cfg as { sections: Array<Record<string, unknown>> }).sections)
        : []
      const out: string[] = []
      for (const s of sections) {
        const rows = Array.isArray(s.rows) ? (s.rows as Array<Record<string, unknown>>) : []
        for (const r of rows) if (isNodeKey(r.next_node_key)) out.push(r.next_node_key)
      }
      return out
    }
    case 'handoff':
    case 'end':
      return []
    default: {
      const next = (cfg as { next_node_key?: string }).next_node_key
      return isNodeKey(next) ? [next] : []
    }
  }
}

function edgeIssue(nodeKey: string, path: string, target: unknown, keys: Set<string>): ValidationIssue | null {
  if (!isNodeKey(target)) {
    return { scope: nodeKey, path, message: 'Pick the next node', severity: 'error' }
  }
  if (!keys.has(target)) {
    return {
      scope: nodeKey,
      path,
      message: `Points at "${target}", which no longer exists`,
      severity: 'error',
    }
  }
  return null
}

export function validateNode(node: ValidatableNode, keys: Set<string>): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const cfg = node.config ?? {}
  const push = (i: ValidationIssue | null) => {
    if (i) issues.push(i)
  }
  const err = (path: string, message: string) =>
    issues.push({ scope: node.node_key, path, message, severity: 'error' })

  switch (node.node_type) {
    case 'start':
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break

    case 'send_message':
      if (!nonEmpty((cfg as any).text)) err('text', 'Message text is required')
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break

    case 'send_buttons': {
      if (!nonEmpty((cfg as any).text)) err('text', 'Body text is required')
      const buttons = Array.isArray((cfg as any).buttons) ? (cfg as any).buttons : []
      if (buttons.length === 0) err('buttons', 'Add at least one button')
      // Meta hard-caps interactive button messages at three.
      if (buttons.length > 3) err('buttons', 'WhatsApp allows at most 3 buttons')
      const ids = new Set<string>()
      buttons.forEach((b: any, i: number) => {
        if (!nonEmpty(b?.reply_id)) err(`buttons[${i}].reply_id`, 'Button id is required')
        else if (ids.has(b.reply_id)) err(`buttons[${i}].reply_id`, 'Button ids must be unique')
        else ids.add(b.reply_id)
        if (!nonEmpty(b?.title)) err(`buttons[${i}].title`, 'Button label is required')
        else if (b.title.length > 20) err(`buttons[${i}].title`, 'WhatsApp truncates labels past 20 characters')
        push(edgeIssue(node.node_key, `buttons[${i}].next_node_key`, b?.next_node_key, keys))
      })
      break
    }

    case 'send_list': {
      if (!nonEmpty((cfg as any).text)) err('text', 'Body text is required')
      if (!nonEmpty((cfg as any).button_label)) err('button_label', 'List button label is required')
      const sections = Array.isArray((cfg as any).sections) ? (cfg as any).sections : []
      let rowCount = 0
      const ids = new Set<string>()
      sections.forEach((s: any, si: number) => {
        const rows = Array.isArray(s?.rows) ? s.rows : []
        if (rows.length === 0) err(`sections[${si}].rows`, 'Add at least one row')
        rows.forEach((r: any, ri: number) => {
          rowCount += 1
          if (!nonEmpty(r?.reply_id)) err(`sections[${si}].rows[${ri}].reply_id`, 'Row id is required')
          else if (ids.has(r.reply_id)) err(`sections[${si}].rows[${ri}].reply_id`, 'Row ids must be unique')
          else ids.add(r.reply_id)
          if (!nonEmpty(r?.title)) err(`sections[${si}].rows[${ri}].title`, 'Row title is required')
          push(edgeIssue(node.node_key, `sections[${si}].rows[${ri}].next_node_key`, r?.next_node_key, keys))
        })
      })
      if (rowCount === 0) err('sections', 'A list needs at least one row')
      // Meta counts rows globally, not per section.
      if (rowCount > 10) err('sections', 'WhatsApp allows at most 10 list rows in total')
      break
    }

    case 'send_media': {
      const type = (cfg as any).media_type
      if (!['image', 'video', 'document'].includes(type)) {
        err('media_type', 'Pick image, video, or document')
      }
      if (!nonEmpty((cfg as any).media_url)) err('media_url', 'Media URL is required')
      else {
        try {
          const u = new URL(String((cfg as any).media_url))
          if (u.protocol !== 'https:') err('media_url', 'WhatsApp only fetches media over https')
        } catch {
          err('media_url', 'Media URL is not a valid URL')
        }
      }
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break
    }

    case 'send_template':
      if (!nonEmpty((cfg as any).template_name)) err('template_name', 'Template name is required')
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break

    case 'collect_input': {
      if (!nonEmpty((cfg as any).prompt_text)) err('prompt_text', 'Prompt text is required')
      const varKey = (cfg as any).var_key
      if (!nonEmpty(varKey)) err('var_key', 'Variable name is required')
      else if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(varKey)) {
        err('var_key', 'Use letters, digits, and underscores; must not start with a digit')
      }
      if ((cfg as any).validation === 'regex') {
        if (!nonEmpty((cfg as any).regex)) err('regex', 'A pattern is required for regex validation')
        else {
          try {
            new RegExp(String((cfg as any).regex))
          } catch {
            err('regex', 'Pattern is not a valid regular expression')
          }
        }
      }
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break
    }

    case 'condition': {
      const subject = (cfg as any).subject
      if (!nonEmpty(subject)) err('subject', 'Pick what to check')
      if (subject !== 'message_text' && !nonEmpty((cfg as any).subject_key)) {
        err('subject_key', 'This condition needs a subject')
      }
      const op = (cfg as any).operator
      if (!['equals', 'contains', 'present', 'absent'].includes(op)) {
        err('operator', 'Pick a comparison')
      }
      if ((op === 'equals' || op === 'contains') && !nonEmpty((cfg as any).value)) {
        err('value', 'A comparison value is required')
      }
      push(edgeIssue(node.node_key, 'true_next', (cfg as any).true_next, keys))
      push(edgeIssue(node.node_key, 'false_next', (cfg as any).false_next, keys))
      break
    }

    case 'set_tag':
      if (!['add', 'remove'].includes((cfg as any).mode)) err('mode', 'Pick add or remove')
      if (!nonEmpty((cfg as any).tag_id)) err('tag_id', 'Pick a tag')
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break

    case 'wait': {
      const amount = (cfg as any).amount
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        err('amount', 'Wait amount must be greater than 0')
      }
      if (!['minutes', 'hours', 'days'].includes(String((cfg as any).unit))) {
        err('unit', 'Wait unit must be minutes, hours, or days')
      }
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break
    }

    case 'webhook': {
      const url = (cfg as any).url
      if (!nonEmpty(url)) err('url', 'Webhook URL is required')
      else {
        try {
          const u = new URL(String(url))
          if (u.protocol !== 'http:' && u.protocol !== 'https:') {
            err('url', 'Webhook URL must use http or https')
          }
        } catch {
          err('url', 'Webhook URL is not a valid URL')
        }
      }
      const saveAs = (cfg as any).save_response_as
      if (saveAs !== undefined && saveAs !== '' && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(String(saveAs))) {
        err('save_response_as', 'Variable name must be letters, digits, and underscores')
      }
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break
    }

    case 'create_ticket':
      if (!nonEmpty((cfg as any).subject)) err('subject', 'Ticket subject is required')
      push(edgeIssue(node.node_key, 'next_node_key', (cfg as any).next_node_key, keys))
      break

    case 'handoff':
    case 'end':
      // Terminal nodes need no configuration.
      break

    default:
      err('node_type', `Unknown node type: ${node.node_type}`)
  }

  return issues
}

export function validateTrigger(
  triggerType: FlowTriggerType | string,
  cfg: Record<string, unknown>
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const err = (path: string, message: string) =>
    issues.push({ scope: 'trigger', path, message, severity: 'error' })

  if (triggerType === 'keyword') {
    const k = cfg.keywords
    if (!Array.isArray(k) || k.length === 0) err('keywords', 'Add at least one keyword')
    else if (k.some((v) => typeof v !== 'string' || v.trim() === '')) {
      err('keywords', 'Keywords cannot be empty')
    }
    // A missing match_type defaults to "contains" in the engine, so only
    // an explicit unrecognised value is invalid — otherwise a flow
    // showing the default in the UI would be rejected.
    if (cfg.match_type != null && cfg.match_type !== 'exact' && cfg.match_type !== 'contains') {
      err('match_type', 'Match type must be "exact" or "contains"')
    }
  } else if (triggerType === 'schedule') {
    if (!['hourly', 'daily', 'weekly'].includes(String(cfg.frequency))) {
      err('frequency', 'Pick hourly, daily, or weekly')
    }
    if (cfg.frequency !== 'hourly' && !/^\d{1,2}:\d{2}$/.test(String(cfg.time_of_day ?? ''))) {
      err('time_of_day', 'Time must be in HH:mm format')
    }
    if (cfg.frequency === 'weekly') {
      const d = Number(cfg.day_of_week)
      if (!Number.isInteger(d) || d < 0 || d > 6) err('day_of_week', 'Pick a day of the week')
    }
    if (cfg.audience === 'tagged' && !nonEmpty(cfg.tag_id)) {
      err('tag_id', 'Pick the tag whose contacts this flow targets')
    }
  }

  return issues
}

/** Convenience: does this flow have any blocking issue? */
export function hasBlockingIssues(issues: ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === 'error')
}
