/**
 * Derive canvas edges from a flow's node list, and the inverse
 * operations the canvas needs when the user drags or deletes.
 *
 * Ported from wacrm's `src/lib/flows/edges.ts`.
 *
 * Edges live INSIDE each node's `config` JSONB (each button row / list
 * row / condition branch carries its own `next_node_key`). The canvas
 * needs them as a flat `{ source, target, label, sourceHandle }` list
 * to render arrows, and the labels need to be meaningful — a
 * send_buttons node with three buttons is useless on a canvas if its
 * three outgoing arrows are unlabelled.
 *
 * This lives in `lib/` rather than beside the canvas component because
 * it is pure data manipulation with no React Flow types in it, which
 * makes it trivially testable and keeps the canvas free of edge
 * bookkeeping.
 *
 * `sourceHandle` ids are stable strings the canvas wires to its
 * per-node connection points:
 *   - `next`              single-outgoing nodes
 *   - `button:<reply_id>` send_buttons rows
 *   - `row:<reply_id>`    send_list rows
 *   - `true` / `false`    condition branches
 */

import type { FlowNodeType } from './types'

export interface BuilderNode {
  node_key: string
  node_type: FlowNodeType
  config: Record<string, unknown>
  position_x?: number
  position_y?: number
}

export interface CanvasEdge {
  /** Stable per-edge id — React Flow requires one. */
  id: string
  source: string
  target: string
  /** Which outgoing slot on the source node this edge belongs to. */
  sourceHandle: string
  /** Human-readable label rendered on the canvas. */
  label?: string
}

/** Node types with exactly one outgoing `next_node_key`. */
const SINGLE_OUT: readonly FlowNodeType[] = [
  'start',
  'send_message',
  'send_media',
  'send_template',
  'collect_input',
  'set_tag',
  'wait',
  'webhook',
  'create_ticket',
] as const

function isSingleOut(t: FlowNodeType): boolean {
  return (SINGLE_OUT as readonly string[]).includes(t)
}

export function deriveCanvasEdges(nodes: BuilderNode[]): CanvasEdge[] {
  const knownKeys = new Set(nodes.map((n) => n.node_key))
  const edges: CanvasEdge[] = []

  for (const node of nodes) {
    const cfg = node.config ?? {}

    if (isSingleOut(node.node_type)) {
      const next = (cfg as { next_node_key?: string }).next_node_key
      if (next && knownKeys.has(next)) {
        edges.push({
          id: `${node.node_key}--next--${next}`,
          source: node.node_key,
          target: next,
          sourceHandle: 'next',
        })
      }
      continue
    }

    if (node.node_type === 'condition') {
      const trueNext = (cfg as { true_next?: string }).true_next
      const falseNext = (cfg as { false_next?: string }).false_next
      if (trueNext && knownKeys.has(trueNext)) {
        edges.push({
          id: `${node.node_key}--true--${trueNext}`,
          source: node.node_key,
          target: trueNext,
          sourceHandle: 'true',
          label: 'true',
        })
      }
      if (falseNext && knownKeys.has(falseNext)) {
        edges.push({
          id: `${node.node_key}--false--${falseNext}`,
          source: node.node_key,
          target: falseNext,
          sourceHandle: 'false',
          label: 'false',
        })
      }
      continue
    }

    if (node.node_type === 'send_buttons') {
      const buttons = Array.isArray((cfg as { buttons?: unknown }).buttons)
        ? ((cfg as { buttons: Array<Record<string, unknown>> }).buttons)
        : []
      for (const btn of buttons) {
        const replyId = typeof btn.reply_id === 'string' ? btn.reply_id : null
        const next = typeof btn.next_node_key === 'string' ? btn.next_node_key : null
        const title = typeof btn.title === 'string' ? btn.title : null
        if (!replyId || !next || !knownKeys.has(next)) continue
        edges.push({
          id: `${node.node_key}--button:${replyId}--${next}`,
          source: node.node_key,
          target: next,
          sourceHandle: `button:${replyId}`,
          label: title ?? replyId,
        })
      }
      continue
    }

    if (node.node_type === 'send_list') {
      const sections = Array.isArray((cfg as { sections?: unknown }).sections)
        ? ((cfg as { sections: Array<Record<string, unknown>> }).sections)
        : []
      for (const section of sections) {
        const rows = Array.isArray(section.rows)
          ? (section.rows as Array<Record<string, unknown>>)
          : []
        for (const row of rows) {
          const replyId = typeof row.reply_id === 'string' ? row.reply_id : null
          const next = typeof row.next_node_key === 'string' ? row.next_node_key : null
          const title = typeof row.title === 'string' ? row.title : null
          if (!replyId || !next || !knownKeys.has(next)) continue
          edges.push({
            id: `${node.node_key}--row:${replyId}--${next}`,
            source: node.node_key,
            target: next,
            sourceHandle: `row:${replyId}`,
            label: title ?? replyId,
          })
        }
      }
      continue
    }

    // handoff / end — terminal, no outgoing edges.
  }

  return edges
}

export interface OutgoingSlot {
  /** Stable id matching the `sourceHandle` scheme above. */
  id: string
  /** Visible label rendered next to the handle. */
  label: string
}

/**
 * The outgoing slots of a node, in config order so the canvas handles
 * line up with the form fields. Terminal nodes return an empty list.
 */
export function outgoingSlots(node: BuilderNode): OutgoingSlot[] {
  const cfg = node.config ?? {}

  if (isSingleOut(node.node_type)) return [{ id: 'next', label: 'Next' }]

  if (node.node_type === 'condition') {
    return [
      { id: 'true', label: 'true' },
      { id: 'false', label: 'false' },
    ]
  }

  if (node.node_type === 'send_buttons') {
    const buttons = Array.isArray((cfg as { buttons?: unknown }).buttons)
      ? ((cfg as { buttons: Array<Record<string, unknown>> }).buttons)
      : []
    return buttons
      .filter((b) => typeof b.reply_id === 'string' && b.reply_id)
      .map((b) => ({
        id: `button:${b.reply_id as string}`,
        label: (typeof b.title === 'string' && b.title) || (b.reply_id as string),
      }))
  }

  if (node.node_type === 'send_list') {
    const sections = Array.isArray((cfg as { sections?: unknown }).sections)
      ? ((cfg as { sections: Array<Record<string, unknown>> }).sections)
      : []
    const slots: OutgoingSlot[] = []
    for (const section of sections) {
      const rows = Array.isArray(section.rows) ? (section.rows as Array<Record<string, unknown>>) : []
      for (const row of rows) {
        const replyId = typeof row.reply_id === 'string' ? row.reply_id : null
        if (!replyId) continue
        slots.push({
          id: `row:${replyId}`,
          label: (typeof row.title === 'string' && row.title) || replyId,
        })
      }
    }
    return slots
  }

  return []
}

/**
 * The config patch to apply when the user drags an edge from
 * `sourceHandle` to `targetKey`. Returns null when the handle isn't
 * recognised on this node type — defensive; React Flow would have to
 * misroute for that to happen.
 *
 * For send_buttons / send_list only the matching row is patched; the
 * rest of the array passes through unchanged.
 */
export function applyEdgeConnection(
  node: BuilderNode,
  sourceHandle: string,
  targetKey: string
): Record<string, unknown> | null {
  if (isSingleOut(node.node_type)) {
    return sourceHandle === 'next' ? { ...node.config, next_node_key: targetKey } : null
  }

  if (node.node_type === 'condition') {
    if (sourceHandle === 'true') return { ...node.config, true_next: targetKey }
    if (sourceHandle === 'false') return { ...node.config, false_next: targetKey }
    return null
  }

  if (node.node_type === 'send_buttons') {
    if (!sourceHandle.startsWith('button:')) return null
    const replyId = sourceHandle.slice('button:'.length)
    const buttons = Array.isArray((node.config as { buttons?: unknown }).buttons)
      ? ((node.config as { buttons: Array<Record<string, unknown>> }).buttons)
      : []
    if (!buttons.some((b) => b.reply_id === replyId)) return null
    return {
      ...node.config,
      buttons: buttons.map((b) => (b.reply_id === replyId ? { ...b, next_node_key: targetKey } : b)),
    }
  }

  if (node.node_type === 'send_list') {
    if (!sourceHandle.startsWith('row:')) return null
    const replyId = sourceHandle.slice('row:'.length)
    const sections = Array.isArray((node.config as { sections?: unknown }).sections)
      ? ((node.config as { sections: Array<Record<string, unknown>> }).sections)
      : []
    let matched = false
    const next = sections.map((s) => {
      const rows = Array.isArray(s.rows) ? (s.rows as Array<Record<string, unknown>>) : []
      return {
        ...s,
        rows: rows.map((r) => {
          if (r.reply_id === replyId) {
            matched = true
            return { ...r, next_node_key: targetKey }
          }
          return r
        }),
      }
    })
    return matched ? { ...node.config, sections: next } : null
  }

  return null
}

/**
 * Clear every reference to `deletedKey` across all nodes, so deleting a
 * node never leaves a dangling arrow. Cleared refs become the empty
 * string — the same "no target picked" sentinel the builder forms use.
 *
 * Returns a new array; nodes with no matching reference pass through by
 * identity so downstream memoisation doesn't churn.
 */
export function unlinkNodeReferences(nodes: BuilderNode[], deletedKey: string): BuilderNode[] {
  return nodes.map((n) => {
    const patched = patchedConfigWithoutKey(n, deletedKey)
    return patched ? { ...n, config: patched } : n
  })
}

function patchedConfigWithoutKey(
  node: BuilderNode,
  deletedKey: string
): Record<string, unknown> | null {
  const cfg = node.config ?? {}

  if (isSingleOut(node.node_type)) {
    const next = (cfg as { next_node_key?: string }).next_node_key
    if (next !== deletedKey) return null
    return { ...cfg, next_node_key: '' }
  }

  if (node.node_type === 'condition') {
    const c = cfg as { true_next?: string; false_next?: string }
    const trueMatch = c.true_next === deletedKey
    const falseMatch = c.false_next === deletedKey
    if (!trueMatch && !falseMatch) return null
    return {
      ...cfg,
      ...(trueMatch ? { true_next: '' } : {}),
      ...(falseMatch ? { false_next: '' } : {}),
    }
  }

  if (node.node_type === 'send_buttons') {
    const buttons = Array.isArray((cfg as { buttons?: unknown }).buttons)
      ? ((cfg as { buttons: Array<Record<string, unknown>> }).buttons)
      : []
    if (!buttons.some((b) => b.next_node_key === deletedKey)) return null
    return {
      ...cfg,
      buttons: buttons.map((b) => (b.next_node_key === deletedKey ? { ...b, next_node_key: '' } : b)),
    }
  }

  if (node.node_type === 'send_list') {
    const sections = Array.isArray((cfg as { sections?: unknown }).sections)
      ? ((cfg as { sections: Array<Record<string, unknown>> }).sections)
      : []
    let dirty = false
    const next = sections.map((s) => {
      const rows = Array.isArray(s.rows) ? (s.rows as Array<Record<string, unknown>>) : []
      return {
        ...s,
        rows: rows.map((r) => {
          if (r.next_node_key === deletedKey) {
            dirty = true
            return { ...r, next_node_key: '' }
          }
          return r
        }),
      }
    })
    return dirty ? { ...cfg, sections: next } : null
  }

  return null
}

/**
 * Clear a single slot — used when the user selects an edge on the
 * canvas and presses Delete.
 */
export function clearEdgeSlot(node: BuilderNode, sourceHandle: string): Record<string, unknown> | null {
  return applyEdgeConnection(node, sourceHandle, '')
}
