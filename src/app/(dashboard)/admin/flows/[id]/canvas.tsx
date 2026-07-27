'use client'

/**
 * Flow canvas.
 *
 * Renders the node graph as a top-down tree with SVG connectors, laid out
 * automatically from the edges stored in each node's config. Authors never
 * position nodes by hand — the layout is derived, so a flow always reads
 * correctly no matter how it was built or imported from a template.
 *
 * Layout: breadth-first from the entry node assigns depth (row); siblings
 * spread horizontally within their row. Nodes unreachable from the entry are
 * collected into a trailing "orphans" row so they stay visible and fixable.
 */

import { useMemo } from 'react'
import { AlertCircle, Flag } from 'lucide-react'
import { getNextKeys } from '@/lib/flows/engine'
import type { FlowNodeRow, ValidationIssue } from '@/lib/flows/types'
import { NODE_META } from './node-meta'
import { cn } from '@/lib/utils'

const NODE_W = 210
const NODE_H = 78
const GAP_X = 34
const GAP_Y = 62

interface Placed {
  node: FlowNodeRow
  x: number
  y: number
  orphan: boolean
}

function layout(nodes: FlowNodeRow[], entryKey: string | null) {
  const byKey = new Map(nodes.map((n) => [n.node_key, n]))
  const depth = new Map<string, number>()
  const order: string[] = []

  // BFS from the entry node so each node sits one row below its parent.
  if (entryKey && byKey.has(entryKey)) {
    const queue: string[] = [entryKey]
    depth.set(entryKey, 0)
    while (queue.length) {
      const key = queue.shift()!
      order.push(key)
      const node = byKey.get(key)
      if (!node) continue
      for (const next of getNextKeys(node)) {
        if (!byKey.has(next) || depth.has(next)) continue
        depth.set(next, (depth.get(key) ?? 0) + 1)
        queue.push(next)
      }
    }
  }

  // Anything BFS never reached still needs a home on the canvas.
  const orphans = nodes.filter((n) => !depth.has(n.node_key))
  const maxDepth = depth.size ? Math.max(...Array.from(depth.values())) : -1
  orphans.forEach((n) => depth.set(n.node_key, maxDepth + 1))

  const rows = new Map<number, string[]>()
  for (const node of nodes) {
    const d = depth.get(node.node_key) ?? 0
    const bucket = rows.get(d) || []
    bucket.push(node.node_key)
    rows.set(d, bucket)
  }

  const widest = Math.max(1, ...Array.from(rows.values()).map((r) => r.length))
  const canvasWidth = widest * NODE_W + (widest - 1) * GAP_X

  const placed: Placed[] = []
  const orphanKeys = new Set(orphans.map((o) => o.node_key))

  for (const [d, keys] of Array.from(rows.entries()).sort((a, b) => a[0] - b[0])) {
    const rowWidth = keys.length * NODE_W + (keys.length - 1) * GAP_X
    const startX = (canvasWidth - rowWidth) / 2
    keys.forEach((key, i) => {
      const node = byKey.get(key)
      if (!node) return
      placed.push({
        node,
        x: startX + i * (NODE_W + GAP_X),
        y: d * (NODE_H + GAP_Y),
        orphan: orphanKeys.has(key),
      })
    })
  }

  const height = (rows.size || 1) * NODE_H + Math.max(0, rows.size - 1) * GAP_Y
  return { placed, width: canvasWidth, height }
}

export default function FlowCanvas({
  nodes,
  entryKey,
  selected,
  issues,
  onSelect,
}: {
  nodes: FlowNodeRow[]
  entryKey: string | null
  selected: string | null
  issues: ValidationIssue[]
  onSelect: (key: string) => void
}) {
  const { placed, width, height } = useMemo(() => layout(nodes, entryKey), [nodes, entryKey])
  const positions = useMemo(() => new Map(placed.map((p) => [p.node.node_key, p])), [placed])

  const errorKeys = useMemo(
    () => new Set(issues.filter((i) => i.severity === 'error' && i.node_key).map((i) => i.node_key as string)),
    [issues]
  )

  // Build the connector paths once per layout change.
  const edges = useMemo(() => {
    const list: { from: string; to: string; d: string }[] = []
    for (const { node } of placed) {
      const source = positions.get(node.node_key)
      if (!source) continue
      for (const nextKey of getNextKeys(node)) {
        const target = positions.get(nextKey)
        if (!target) continue

        const x1 = source.x + NODE_W / 2
        const y1 = source.y + NODE_H
        const x2 = target.x + NODE_W / 2
        const y2 = target.y
        const midY = y1 + (y2 - y1) / 2

        // Vertical-first cubic keeps crossings readable in wide trees.
        list.push({
          from: node.node_key,
          to: nextKey,
          d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
        })
      }
    }
    return list
  }, [placed, positions])

  if (nodes.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-8">
        <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
          <Flag className="w-6 h-6 text-muted-foreground" />
        </div>
        <h3 className="text-sm font-semibold">This flow is empty</h3>
        <p className="text-xs text-muted-foreground mt-1.5 max-w-xs leading-relaxed">
          Add your first step from the palette on the left. Most flows start with a message or a set of buttons.
        </p>
      </div>
    )
  }

  return (
    <div className="h-full overflow-auto p-10">
      <div className="relative mx-auto" style={{ width, height, minWidth: '100%' }}>
        <svg
          className="absolute inset-0 pointer-events-none overflow-visible"
          width={width}
          height={height}
          aria-hidden
        >
          <defs>
            <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="hsl(var(--muted-foreground))" opacity="0.55" />
            </marker>
          </defs>
          {edges.map((edge, i) => {
            const highlight = selected === edge.from || selected === edge.to
            return (
              <path
                key={i}
                d={edge.d}
                fill="none"
                stroke={highlight ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                strokeOpacity={highlight ? 0.9 : 0.35}
                strokeWidth={highlight ? 2 : 1.5}
                markerEnd="url(#flow-arrow)"
              />
            )
          })}
        </svg>

        {placed.map(({ node, x, y, orphan }) => {
          const meta = NODE_META[node.node_type]
          const Icon = meta.icon
          const isSelected = selected === node.node_key
          const isEntry = entryKey === node.node_key
          const hasError = errorKeys.has(node.node_key)

          return (
            <button
              key={node.node_key}
              onClick={() => onSelect(node.node_key)}
              className={cn(
                'absolute text-left rounded-xl border-2 bg-card p-3 transition-all hover:shadow-md',
                isSelected ? 'shadow-lg' : 'shadow-sm',
                orphan && 'opacity-70 border-dashed'
              )}
              style={{
                left: x,
                top: y,
                width: NODE_W,
                height: NODE_H,
                borderColor: isSelected ? meta.color : hasError ? 'hsl(var(--destructive))' : 'hsl(var(--border))',
              }}
            >
              {isEntry && (
                <span
                  className="absolute -top-2.5 left-3 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white"
                  style={{ background: meta.color }}
                >
                  Start
                </span>
              )}
              {hasError && (
                <AlertCircle className="absolute -top-2 -right-2 w-4 h-4 text-destructive bg-card rounded-full" />
              )}

              <div className="flex items-center gap-2.5 h-full">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: `${meta.color}1a` }}
                >
                  <Icon className="w-4 h-4" style={{ color: meta.color }} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold truncate" style={{ color: meta.color }}>
                    {meta.label}
                  </p>
                  <p className="text-[12px] font-medium truncate">{node.node_key}</p>
                  <p className="text-[10.5px] text-muted-foreground truncate">{summarize(node)}</p>
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** One-line preview of what the node actually does. */
function summarize(node: FlowNodeRow): string {
  const cfg = (node.config || {}) as any
  switch (node.node_type) {
    case 'send_buttons':
      return `${(cfg.buttons || []).length} buttons`
    case 'send_list':
      return `${(cfg.sections || []).flatMap((s: any) => s.rows || []).length} rows`
    case 'collect_input':
      return `→ {{vars.${cfg.variable_name || '?'}}}`
    case 'condition':
      return `${cfg.variable_name || '?'} ${cfg.operator || ''}`
    case 'set_tag':
      return `${cfg.action === 'remove' ? 'Remove' : 'Add'} "${cfg.tag || '?'}"`
    case 'delay':
      return `Wait ${cfg.minutes ?? '?'} min`
    case 'send_media':
      return cfg.media_type || 'media'
    default:
      return String(cfg.text || cfg.prompt || cfg.message || NODE_META[node.node_type].blurb).slice(0, 40)
  }
}
