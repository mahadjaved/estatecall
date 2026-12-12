'use client'

/**
 * Single source of truth for the flow editor's state.
 *
 * Ported from wacrm's `src/components/flows/flow-editor-state.tsx`,
 * with their `sonner` toasts swapped for our `addToast` store and their
 * `next-intl` strings inlined.
 *
 * Both views — the list builder and the canvas — read and mutate the
 * same `BuilderState` through `useFlowEditor()`. The provider mounts
 * once inside `FlowEditorShell`, so toggling between views never
 * discards unsaved edits.
 *
 * What lives here:
 *   - The `BuilderState` shape (header fields, trigger, nodes).
 *   - dirty / saving / activating flags, so the header button and the
 *     beforeunload guard share one source of truth.
 *   - Every mutation: name, description, trigger, fallback policy,
 *     addNode / updateNode / updateNodeConfig / updateNodePosition(s) /
 *     removeNode, setEntryNodeKey.
 *   - Side effects: save (PATCH), setActive (POST /activate), remove
 *     (DELETE then navigate).
 *   - Validation issues and the `canActivate` boolean.
 *
 * What does NOT live here: per-view UI state. The list's expanded-card
 * set and the canvas's selected node stay in their own components.
 *
 * `removeNode` DOES clean inbound edges (via `unlinkNodeReferences`) —
 * wacrm left that to the validator in their list view, but since our
 * canvas supports keyboard delete, an accidental Delete keypress
 * shouldn't silently leave a graph full of dangling arrows.
 */

import { useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { addToast } from '@/lib/toast-store'
import { unlinkNodeReferences, type BuilderNode } from '@/lib/flows/edges'
import { defaultConfigFor, NODE_META, uniqueNodeKey } from '@/lib/flows/node-meta'
import {
  hasBlockingIssues,
  validateFlow,
  type ValidationIssue,
} from '@/lib/flows/validate'
import type {
  FlowFallbackPolicy,
  FlowNodeRow,
  FlowNodeType,
  FlowRow,
  FlowStatus,
  FlowTriggerType,
} from '@/lib/flows/types'

// ============================================================
// State shape
// ============================================================

export interface BuilderState {
  name: string
  description: string
  trigger_type: FlowTriggerType
  trigger_config: Record<string, unknown>
  fallback_policy: FlowFallbackPolicy
  entry_node_key: string | null
  status: FlowStatus
  nodes: BuilderNode[]
}

export interface FlowEditorContextValue {
  /** Immutable post-load envelope: id, timestamps, counters. */
  flow: FlowRow

  state: BuilderState
  /**
   * Dirty-tracking setState. Flips `dirty` on every call. Panels that
   * mutate several fields atomically (the trigger editor, for one) use
   * this rather than fanning out granular setters.
   */
  setState: (updater: BuilderState | ((prev: BuilderState) => BuilderState)) => void

  dirty: boolean
  saving: boolean
  activating: boolean
  issues: ValidationIssue[]
  canActivate: boolean
  /** False for viewers — every mutating control renders disabled. */
  canEdit: boolean

  /** Returns the generated key so the caller can scroll to / open it. */
  addNode: (type: FlowNodeType) => string
  updateNode: (key: string, patch: Partial<BuilderNode>) => void
  updateNodeConfig: (key: string, patch: Record<string, unknown>) => void
  updateNodePosition: (key: string, x: number, y: number) => void
  updateNodePositions: (positions: Record<string, { x: number; y: number }>) => void
  removeNode: (key: string) => void
  setEntryNodeKey: (key: string) => void

  save: () => Promise<boolean>
  setActive: (active: boolean) => Promise<void>
  remove: () => Promise<void>

  /**
   * Transient "look here" signal, set when a validation issue is
   * clicked. Both views subscribe: the list scrolls the row into view
   * and flashes it, the canvas pans to the node. Auto-clears after
   * 1.6s so the flash is one-shot.
   *
   * It lives in context rather than view state so the panel can be
   * rendered once in the shell and still drive whichever view is
   * mounted.
   */
  focusedNodeKey: string | null
  focusNode: (key: string) => void
}

const FlowEditorContext = createContext<FlowEditorContextValue | null>(null)

export function useFlowEditor(): FlowEditorContextValue {
  const ctx = useContext(FlowEditorContext)
  if (!ctx) throw new Error('useFlowEditor must be used inside <FlowEditorProvider>')
  return ctx
}

function toBuilderNodes(rows: FlowNodeRow[]): BuilderNode[] {
  return rows.map((r) => ({
    node_key: r.node_key,
    node_type: r.node_type,
    config: r.config ?? {},
    position_x: r.position_x ?? 0,
    position_y: r.position_y ?? 0,
  }))
}

export function FlowEditorProvider({
  flow,
  initialNodes,
  canEdit,
  children,
}: {
  flow: FlowRow
  initialNodes: FlowNodeRow[]
  canEdit: boolean
  children: ReactNode
}) {
  const { navigate } = useDashboardNavigation()

  const [state, setStateRaw] = useState<BuilderState>(() => ({
    name: flow.name ?? '',
    description: flow.description ?? '',
    trigger_type: flow.trigger_type,
    trigger_config: (flow.trigger_config as Record<string, unknown>) ?? {},
    fallback_policy: flow.fallback_policy,
    entry_node_key: flow.entry_node_key,
    status: flow.status,
    nodes: toBuilderNodes(initialNodes),
  }))

  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [activating, setActivating] = useState(false)
  const [focusedNodeKey, setFocusedNodeKey] = useState<string | null>(null)

  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const setState = useCallback(
    (updater: BuilderState | ((prev: BuilderState) => BuilderState)) => {
      setStateRaw((prev) => (typeof updater === 'function' ? updater(prev) : updater))
      setDirty(true)
    },
    []
  )

  // ---- validation, recomputed on every edit -----------------------
  const issues = useMemo(
    () =>
      validateFlow({
        name: state.name,
        trigger_type: state.trigger_type,
        trigger_config: state.trigger_config,
        entry_node_key: state.entry_node_key,
        nodes: state.nodes.map((n) => ({
          node_key: n.node_key,
          node_type: n.node_type,
          config: n.config,
        })),
      }),
    [state]
  )

  const canActivate = !hasBlockingIssues(issues)

  // ---- node mutations ---------------------------------------------
  const addNode = useCallback(
    (type: FlowNodeType): string => {
      const key = uniqueNodeKey(
        NODE_META[type].label,
        state.nodes.map((n) => n.node_key)
      )
      setState((prev) => ({
        ...prev,
        nodes: [
          ...prev.nodes,
          { node_key: key, node_type: type, config: defaultConfigFor(type), position_x: 0, position_y: 0 },
        ],
        // The first node added becomes the entry point automatically —
        // otherwise every new flow starts with an "entry node missing"
        // error the user has to clear by hand.
        entry_node_key: prev.entry_node_key ?? key,
      }))
      return key
    },
    [setState, state.nodes]
  )

  const updateNode = useCallback(
    (key: string, patch: Partial<BuilderNode>) => {
      setState((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.node_key === key ? { ...n, ...patch } : n)),
        // Renaming a node has to carry the entry pointer with it.
        entry_node_key:
          patch.node_key && prev.entry_node_key === key ? patch.node_key : prev.entry_node_key,
      }))
    },
    [setState]
  )

  const updateNodeConfig = useCallback(
    (key: string, patch: Record<string, unknown>) => {
      setState((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.node_key === key ? { ...n, config: { ...n.config, ...patch } } : n
        ),
      }))
    },
    [setState]
  )

  const updateNodePosition = useCallback(
    (key: string, x: number, y: number) => {
      setState((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.node_key === key ? { ...n, position_x: Math.round(x), position_y: Math.round(y) } : n
        ),
      }))
    },
    [setState]
  )

  /**
   * Bulk position write, used by the canvas's dagre auto-layout pass.
   * Deliberately does NOT mark the state dirty: auto-layout is a
   * cosmetic first-open convenience, and flagging it dirty would show
   * "unsaved changes" to someone who only opened the flow to look.
   */
  const updateNodePositions = useCallback((positions: Record<string, { x: number; y: number }>) => {
    setStateRaw((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        const p = positions[n.node_key]
        return p ? { ...n, position_x: Math.round(p.x), position_y: Math.round(p.y) } : n
      }),
    }))
  }, [])

  const removeNode = useCallback(
    (key: string) => {
      setState((prev) => {
        const remaining = unlinkNodeReferences(
          prev.nodes.filter((n) => n.node_key !== key),
          key
        )
        return {
          ...prev,
          nodes: remaining,
          entry_node_key:
            prev.entry_node_key === key ? remaining[0]?.node_key ?? null : prev.entry_node_key,
        }
      })
    },
    [setState]
  )

  const setEntryNodeKey = useCallback(
    (key: string) => setState((prev) => ({ ...prev, entry_node_key: key })),
    [setState]
  )

  // ---- persistence -------------------------------------------------
  const save = useCallback(async (): Promise<boolean> => {
    if (!canEdit) return false
    setSaving(true)
    try {
      const res = await fetch(`/api/flows/${flow.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: state.name,
          description: state.description,
          trigger_type: state.trigger_type,
          trigger_config: state.trigger_config,
          fallback_policy: state.fallback_policy,
          entry_node_key: state.entry_node_key,
          nodes: state.nodes,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not save the flow')

      setDirty(false)
      if (json.deactivated) {
        setStateRaw((prev) => ({ ...prev, status: 'draft' }))
        addToast({ title: json.warning || 'Flow deactivated', type: 'error', variant: 'compact' })
      } else {
        addToast({ title: 'Flow saved', type: 'success', variant: 'compact' })
      }
      return true
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not save the flow',
        type: 'error',
        variant: 'compact',
      })
      return false
    } finally {
      setSaving(false)
    }
  }, [canEdit, flow.id, state])

  const setActive = useCallback(
    async (active: boolean) => {
      if (!canEdit) return
      setActivating(true)
      try {
        // Always persist first: activating a flow whose latest edits are
        // still in the browser would validate the stale server copy.
        if (dirty) {
          const ok = await save()
          if (!ok) return
        }

        const res = await fetch(`/api/flows/${flow.id}/activate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ active }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || 'Could not change the flow status')

        setStateRaw((prev) => ({ ...prev, status: active ? 'active' : 'draft' }))
        addToast({
          title: active ? 'Flow is live' : 'Flow paused',
          type: 'success',
          variant: 'compact',
        })
      } catch (err) {
        addToast({
          title: err instanceof Error ? err.message : 'Could not change the flow status',
          type: 'error',
          variant: 'compact',
        })
      } finally {
        setActivating(false)
      }
    },
    [canEdit, dirty, flow.id, save]
  )

  const remove = useCallback(async () => {
    try {
      const res = await fetch(`/api/flows/${flow.id}`, { method: 'DELETE' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not delete the flow')
      addToast({ title: 'Flow deleted', type: 'success', variant: 'compact' })
      // Clear the guard before navigating, or the router push trips it.
      setDirty(false)
      navigate('/admin/flows')
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not delete the flow',
        type: 'error',
        variant: 'compact',
      })
    }
  }, [flow.id, navigate])

  const focusNode = useCallback((key: string) => {
    setFocusedNodeKey(key)
    if (focusTimer.current) clearTimeout(focusTimer.current)
    focusTimer.current = setTimeout(() => setFocusedNodeKey(null), 1600)
  }, [])

  useEffect(() => () => {
    if (focusTimer.current) clearTimeout(focusTimer.current)
  }, [])

  // Browser-level unsaved-changes guard. In-app navigation is covered
  // by the header's own confirm.
  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const value = useMemo<FlowEditorContextValue>(
    () => ({
      flow,
      state,
      setState,
      dirty,
      saving,
      activating,
      issues,
      canActivate,
      canEdit,
      addNode,
      updateNode,
      updateNodeConfig,
      updateNodePosition,
      updateNodePositions,
      removeNode,
      setEntryNodeKey,
      save,
      setActive,
      remove,
      focusedNodeKey,
      focusNode,
    }),
    [
      flow,
      state,
      setState,
      dirty,
      saving,
      activating,
      issues,
      canActivate,
      canEdit,
      addNode,
      updateNode,
      updateNodeConfig,
      updateNodePosition,
      updateNodePositions,
      removeNode,
      setEntryNodeKey,
      save,
      setActive,
      remove,
      focusedNodeKey,
      focusNode,
    ]
  )

  return <FlowEditorContext.Provider value={value}>{children}</FlowEditorContext.Provider>
}
