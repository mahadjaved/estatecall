'use client'

/**
 * Canvas / mind-map view of a flow.
 *
 * Ported from wacrm's `src/components/flows/flow-canvas.tsx`, using the
 * same libraries they do (`@xyflow/react` for the graph, `@dagrejs/dagre`
 * for auto-layout) — both newly installed here, since we had no
 * node-graph library.
 *
 * What this view does:
 *   - Renders every node as a draggable tile with pan, zoom, and a
 *     minimap. Drag positions persist through the editor context, and
 *     are written on drag-stop rather than every frame.
 *   - Renders labelled edges per outgoing slot (button title, list row
 *     title, true/false) so a branching flow reads as a decision tree.
 *   - Click a node → side panel with the same per-node form the list
 *     view uses, plus "Set as entry" and "Delete".
 *   - Drag from a source handle to another node's target handle →
 *     wires that slot's `next_node_key`. Multi-outgoing types get one
 *     handle per slot so the user picks which branch they're wiring.
 *   - Delete / Backspace on a selected node removes it and clears every
 *     inbound reference, so no dangling arrows are left behind.
 *   - Runs dagre auto-layout once for flows whose positions are all
 *     zero (brand-new and template-cloned flows), which would otherwise
 *     render as one pile at the origin.
 *
 * The toggle in `flow-editor-shell.tsx` swaps this in for
 * `<FlowBuilder>`. Both read the same `BuilderState`, so toggling never
 * discards an unsaved edit.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge as RfEdge,
  type Node as RfNode,
  type NodeChange,
  type NodeProps,
  type OnNodeDrag,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Star, Trash2, X } from 'lucide-react'
import { useTheme } from 'next-themes'

import { useFlowEditor } from './flow-editor-state'
import { NodeConfigForm } from './node-config-form'
import { AddNodeMenu } from './add-node-menu'
import { applyEdgeConnection, deriveCanvasEdges, outgoingSlots } from '@/lib/flows/edges'
import { autoLayout, shouldAutoLayout } from '@/lib/flows/layout'
import { NODE_META, summarizeNode } from '@/lib/flows/node-meta'
import type { FlowNodeType } from '@/lib/flows/types'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface TagOption {
  id: string
  name: string
}

interface TileData extends Record<string, unknown> {
  node_key: string
  node_type: FlowNodeType
  config: Record<string, unknown>
  isEntry: boolean
  hasError: boolean
  isFocused: boolean
  slots: { id: string; label: string }[]
}

const NODE_WIDTH = 240
const NODE_HEIGHT = 92

/** One canvas tile. Memoised by React Flow via the nodeTypes map. */
function FlowTile({ data, selected }: NodeProps) {
  const d = data as TileData
  const meta = NODE_META[d.node_type]
  const Icon = meta.icon

  return (
    <div
      className={cn(
        // `meta.tint` carries both the border hue and a 10% background wash.
        // A `bg-card` on the same element loses to it, so the tile was
        // effectively transparent and the canvas grid showed through. The
        // opaque base is painted by a child layer below instead; this element
        // keeps only the tint + border.
        'relative isolate rounded-xl border-2 px-3 py-2.5 shadow-sm transition-all',
        meta.tint,
        selected && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
        d.hasError && 'border-destructive',
        d.isFocused && 'ring-2 ring-primary'
      )}
      style={{ width: NODE_WIDTH }}
    >
      {/* Opaque underlay. Sits behind the tint so the node reads as a solid
          card — white in light mode, near-black in dark — instead of letting
          the dotted canvas background bleed through. */}
      <span
        aria-hidden
        className="absolute inset-0 -z-10 rounded-[calc(0.75rem-2px)] bg-background"
      />

      {/* Terminal nodes are never a source; the start of the graph is
          still a valid target so a loop back to it can be drawn. */}
      <Handle type="target" position={Position.Top} className="!h-2 !w-2 !bg-muted-foreground" />

      <div className="flex items-center gap-2">
        <span
          className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-md', meta.tint)}
        >
          <Icon className={cn('h-3.5 w-3.5', meta.color)} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="truncate text-xs font-semibold">{meta.label}</span>
            {d.isEntry && <Star className="h-3 w-3 shrink-0 fill-primary text-primary" />}
          </span>
          <code className="block truncate text-[10px] text-muted-foreground">{d.node_key}</code>
        </span>
      </div>

      <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
        {summarizeNode(d.node_type, d.config)}
      </p>

      {/* One source handle per outgoing slot, spread along the bottom
          edge and labelled, so wiring a three-button menu is
          unambiguous about which button you're connecting. */}
      {d.slots.map((slot, i) => {
        const left = ((i + 1) / (d.slots.length + 1)) * 100
        return (
          <div key={slot.id}>
            <Handle
              id={slot.id}
              type="source"
              position={Position.Bottom}
              style={{ left: `${left}%` }}
              className="!h-2.5 !w-2.5 !bg-primary"
            />
            {d.slots.length > 1 && (
              <span
                className="pointer-events-none absolute -bottom-4 -translate-x-1/2 whitespace-nowrap text-[9px] text-muted-foreground"
                style={{ left: `${left}%` }}
              >
                {slot.label.slice(0, 12)}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

const nodeTypes = { flowTile: FlowTile }

function CanvasInner({ tags }: { tags: TagOption[] }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    state,
    issues,
    canEdit,
    addNode,
    removeNode,
    setEntryNodeKey,
    updateNodeConfig,
    updateNodePosition,
    updateNodePositions,
    focusedNodeKey,
  } = useFlowEditor()

  const { screenToFlowPosition, setCenter } = useReactFlow()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const laidOut = useRef(false)

  // ---- auto-layout, once ------------------------------------------
  useEffect(() => {
    if (laidOut.current) return
    if (!shouldAutoLayout(state.nodes)) {
      laidOut.current = true
      return
    }
    if (state.nodes.length === 0) return

    const positions = autoLayout(
      state.nodes.map((n) => ({ id: n.node_key, width: NODE_WIDTH, height: NODE_HEIGHT })),
      deriveCanvasEdges(state.nodes).map((e) => ({ source: e.source, target: e.target }))
    )
    const asRecord: Record<string, { x: number; y: number }> = {}
    positions.forEach((p, key) => {
      asRecord[key] = p
    })
    updateNodePositions(asRecord)
    laidOut.current = true
  }, [state.nodes, updateNodePositions])

  // ---- pan to the node the validation panel pointed at -------------
  useEffect(() => {
    if (!focusedNodeKey) return
    const node = state.nodes.find((n) => n.node_key === focusedNodeKey)
    if (!node) return
    setCenter((node.position_x ?? 0) + NODE_WIDTH / 2, (node.position_y ?? 0) + NODE_HEIGHT / 2, {
      zoom: 1,
      duration: 500,
    })
    setSelectedKey(focusedNodeKey)
  }, [focusedNodeKey, setCenter, state.nodes])

  const rfNodes = useMemo<RfNode[]>(
    () =>
      state.nodes.map((n) => ({
        id: n.node_key,
        type: 'flowTile',
        position: { x: n.position_x ?? 0, y: n.position_y ?? 0 },
        selected: n.node_key === selectedKey,
        draggable: canEdit,
        data: {
          node_key: n.node_key,
          node_type: n.node_type,
          config: n.config,
          isEntry: state.entry_node_key === n.node_key,
          hasError: issues.some((i) => i.scope === n.node_key && i.severity === 'error'),
          isFocused: focusedNodeKey === n.node_key,
          slots: outgoingSlots(n),
        } satisfies TileData,
      })),
    [state.nodes, state.entry_node_key, issues, selectedKey, focusedNodeKey, canEdit]
  )

  const rfEdges = useMemo<RfEdge[]>(
    () =>
      deriveCanvasEdges(state.nodes).map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        label: e.label,
        animated: true,
        style: { strokeWidth: 1.5 },
        labelStyle: { fontSize: 10 },
      })),
    [state.nodes]
  )

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      // Selection is the only change we mirror live; positions land on
      // drag-stop so a drag doesn't push one state update per frame.
      for (const change of changes) {
        if (change.type === 'select' && change.selected) setSelectedKey(change.id)
      }
    },
    []
  )

  const onNodeDragStop: OnNodeDrag = useCallback(
    (_event, node) => {
      if (!canEdit) return
      updateNodePosition(node.id, node.position.x, node.position.y)
    },
    [canEdit, updateNodePosition]
  )

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!canEdit) return
      if (!connection.source || !connection.target || !connection.sourceHandle) return
      const node = state.nodes.find((n) => n.node_key === connection.source)
      if (!node) return
      const patch = applyEdgeConnection(node, connection.sourceHandle, connection.target)
      if (patch) updateNodeConfig(node.node_key, patch)
    },
    [canEdit, state.nodes, updateNodeConfig]
  )

  const onEdgesDelete = useCallback(
    (edges: RfEdge[]) => {
      if (!canEdit) return
      for (const edge of edges) {
        const node = state.nodes.find((n) => n.node_key === edge.source)
        if (!node || !edge.sourceHandle) continue
        // Clearing to '' rather than deleting the key keeps the slot
        // visible in the form as "no target picked".
        const patch = applyEdgeConnection(node, edge.sourceHandle, '')
        if (patch) updateNodeConfig(node.node_key, patch)
      }
    },
    [canEdit, state.nodes, updateNodeConfig]
  )

  const onNodesDelete = useCallback(
    (nodes: RfNode[]) => {
      if (!canEdit) return
      for (const node of nodes) removeNode(node.id)
      setSelectedKey(null)
    },
    [canEdit, removeNode]
  )

  const handleAdd = useCallback(
    (type: FlowNodeType) => {
      const key = addNode(type)
      // Drop it at the centre of what the user is currently looking at,
      // not at the origin they may have panned far away from.
      if (typeof window !== 'undefined') {
        const pos = screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
        updateNodePosition(key, pos.x - NODE_WIDTH / 2, pos.y - NODE_HEIGHT / 2)
      }
      setSelectedKey(key)
    },
    [addNode, screenToFlowPosition, updateNodePosition]
  )

  const selectedNode = state.nodes.find((n) => n.node_key === selectedKey) ?? null

  return (
    <div className="relative h-[calc(100vh-19rem)] min-h-[480px] overflow-hidden rounded-xl border">
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onEdgesDelete={onEdgesDelete}
        onNodesDelete={onNodesDelete}
        onNodeClick={(_e, node) => setSelectedKey(node.id)}
        onPaneClick={() => setSelectedKey(null)}
        deleteKeyCode={canEdit ? ['Backspace', 'Delete'] : null}
        nodesConnectable={canEdit}
        fitView
        proOptions={{ hideAttribution: true }}
        // React Flow ships its dark tokens under its own `.react-flow.dark`
        // class, which the app's `.dark` on <html> does not satisfy — so the
        // zoom controls kept their light defaults (white buttons, white
        // glyphs) on a dark canvas. `colorMode` is what applies that class.
        colorMode={isDark ? 'dark' : 'light'}
        className="bg-muted/20"
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
        <Controls
          showInteractive={false}
          className={cn(
            'overflow-hidden rounded-lg border shadow-sm',
            '[&>button]:border-border [&>button]:bg-background [&>button]:text-foreground',
            '[&>button:hover]:bg-muted'
          )}
        />
        {/* Without `nodeColor` every tile paints in React Flow's default
            fill, which on a card-coloured minimap is the same value as the
            surface — so the preview looked empty. */}
        <MiniMap
          pannable
          zoomable
          className="!bg-card !border !border-border !rounded-lg overflow-hidden"
          nodeColor={() => (isDark ? 'hsl(0 0% 45%)' : 'hsl(0 0% 72%)')}
          nodeStrokeColor={() => (isDark ? 'hsl(0 0% 62%)' : 'hsl(0 0% 45%)')}
          nodeStrokeWidth={2}
          nodeBorderRadius={3}
          maskColor={isDark ? 'hsl(0 0% 0% / 0.6)' : 'hsl(0 0% 0% / 0.12)'}
        />
        {canEdit && (
          <Panel position="top-right">
            <AddNodeMenu onSelect={handleAdd} />
          </Panel>
        )}
        {state.nodes.length === 0 && (
          <Panel position="top-center">
            <div className="mt-16 rounded-lg border border-dashed bg-card/90 px-6 py-5 text-center">
              <p className="text-sm font-medium">This flow is empty</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Add your first step to start building.
              </p>
            </div>
          </Panel>
        )}
      </ReactFlow>

      {selectedNode && (
        <aside className="absolute right-0 top-0 flex h-full w-[360px] flex-col border-l bg-card shadow-lg">
          <div className="flex items-center justify-between border-b p-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {NODE_META[selectedNode.node_type].label}
              </p>
              <code className="text-[11px] text-muted-foreground">{selectedNode.node_key}</code>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canEdit && state.entry_node_key !== selectedNode.node_key && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setEntryNodeKey(selectedNode.node_key)}
                      className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
                    >
                      <Star className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Make this the entry node</TooltipContent>
                </Tooltip>
              )}
              {canEdit && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        removeNode(selectedNode.node_key)
                        setSelectedKey(null)
                      }}
                      className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Delete node</TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setSelectedKey(null)}
                    className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Close</TooltipContent>
              </Tooltip>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <NodeConfigForm node={selectedNode} tags={tags} />
          </div>
        </aside>
      )}
    </div>
  )
}

export function FlowCanvas({ tags }: { tags: TagOption[] }) {
  return (
    <ReactFlowProvider>
      <CanvasInner tags={tags} />
    </ReactFlowProvider>
  )
}
