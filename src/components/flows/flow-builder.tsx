'use client'

/**
 * List view of the flow editor.
 *
 * Ported from wacrm's `src/components/flows/flow-builder.tsx`.
 *
 * This is the accessible, keyboard-navigable counterpart to the canvas:
 * the trigger panel, the fallback policy, and the entry-node picker are
 * list-only (they describe the flow as a whole and don't belong inside
 * a node graph), while the node cards mirror exactly what the canvas
 * shows. Both views mutate the same `BuilderState` through
 * `useFlowEditor`, so switching never loses an edit.
 */

import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Flag,
  Plus,
  Star,
  Trash2,
} from 'lucide-react'

import { useFlowEditor } from './flow-editor-state'
import { NodeConfigForm } from './node-config-form'
import { AddNodeMenu } from './add-node-menu'
import { Field, SelectField, TextField, NumberField } from './fields'
import { NODE_META, summarizeNode, TRIGGER_META } from '@/lib/flows/node-meta'
import { FLOW_TRIGGER_TYPES, type FlowTriggerType } from '@/lib/flows/types'
import { issueAt } from './fields'
import { cn } from '@/lib/utils'

interface TagOption {
  id: string
  name: string
}

export function FlowBuilder({ tags }: { tags: TagOption[] }) {
  const { state, setState, issues, addNode, removeNode, setEntryNodeKey, canEdit, focusedNodeKey } =
    useFlowEditor()

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({})

  // The validation panel's "jump to issue" signal: expand the node,
  // scroll it into view, and let the ring animation draw the eye.
  useEffect(() => {
    if (!focusedNodeKey) return
    setExpanded((prev) => new Set(prev).add(focusedNodeKey))
    rowRefs.current[focusedNodeKey]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [focusedNodeKey])

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <div className="space-y-5">
      <TriggerPanel />

      {/* ---- nodes ---- */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Steps</h2>
            <p className="text-xs text-muted-foreground">
              {state.nodes.length} {state.nodes.length === 1 ? 'node' : 'nodes'} · the entry node is
              marked with a star
            </p>
          </div>
          {canEdit && <AddNodeMenu onSelect={(t) => setExpanded((p) => new Set(p).add(addNode(t)))} />}
        </div>

        {state.nodes.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center">
            <Flag className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">No steps yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Add your first step to start building the conversation.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {state.nodes.map((node) => {
              const meta = NODE_META[node.node_type]
              const Icon = meta.icon
              const isEntry = state.entry_node_key === node.node_key
              const isOpen = expanded.has(node.node_key)
              const nodeIssues = issues.filter((i) => i.scope === node.node_key)
              const hasError = nodeIssues.some((i) => i.severity === 'error')

              return (
                <div
                  key={node.node_key}
                  ref={(el) => {
                    rowRefs.current[node.node_key] = el
                  }}
                  className={cn(
                    'card-surface overflow-hidden transition-shadow',
                    hasError && 'border-destructive/50',
                    focusedNodeKey === node.node_key && 'ring-2 ring-primary'
                  )}
                >
                  <div className="flex items-center gap-3 p-3">
                    <button
                      type="button"
                      onClick={() => toggle(node.node_key)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                          meta.tint
                        )}
                      >
                        <Icon className={cn('h-4 w-4', meta.color)} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{meta.label}</span>
                          <code className="truncate rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                            {node.node_key}
                          </code>
                          {isEntry && (
                            <span className="badge border-primary/30 bg-primary/10 text-primary">
                              <Star className="mr-1 h-2.5 w-2.5" /> entry
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {summarizeNode(node.node_type, node.config)}
                        </span>
                      </span>
                    </button>

                    {canEdit && (
                      <div className="flex shrink-0 items-center gap-1">
                        {!isEntry && (
                          <button
                            type="button"
                            onClick={() => setEntryNodeKey(node.node_key)}
                            className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
                            title="Make this the entry node"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeNode(node.node_key)}
                          className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                          title="Delete node"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t bg-muted/20 p-4">
                      <TextField
                        label="Node key"
                        value={node.node_key}
                        onChange={(v) => {
                          const key = v.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
                          if (!key || state.nodes.some((n) => n.node_key === key)) return
                          // Renaming rewrites every inbound reference so
                          // the graph never breaks mid-edit.
                          setState((prev) => ({
                            ...prev,
                            entry_node_key:
                              prev.entry_node_key === node.node_key ? key : prev.entry_node_key,
                            nodes: prev.nodes.map((n) =>
                              n.node_key === node.node_key
                                ? { ...n, node_key: key }
                                : { ...n, config: renameRefs(n.config, node.node_key, key) }
                            ),
                          }))
                          setExpanded((prev) => {
                            const next = new Set(prev)
                            next.delete(node.node_key)
                            next.add(key)
                            return next
                          })
                        }}
                        hint="Used by other steps to point here."
                        error={issueAt(issues, node.node_key, 'node_key')}
                        disabled={!canEdit}
                      />
                      <NodeConfigForm node={node} tags={tags} />
                      {nodeIssues
                        .filter((i) => i.path === 'reachability')
                        .map((i) => (
                          <p key={i.path} className="text-xs text-amber-600">
                            {i.message}
                          </p>
                        ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      <FallbackPanel />
    </div>
  )
}

/** Rewrite every `next_node_key`-shaped reference from `from` to `to`. */
function renameRefs(
  config: Record<string, unknown>,
  from: string,
  to: string
): Record<string, unknown> {
  const swap = (v: unknown) => (v === from ? to : v)
  const next: Record<string, unknown> = { ...config }

  if (next.next_node_key !== undefined) next.next_node_key = swap(next.next_node_key)
  if (next.true_next !== undefined) next.true_next = swap(next.true_next)
  if (next.false_next !== undefined) next.false_next = swap(next.false_next)

  if (Array.isArray(next.buttons)) {
    next.buttons = (next.buttons as any[]).map((b) => ({ ...b, next_node_key: swap(b.next_node_key) }))
  }
  if (Array.isArray(next.sections)) {
    next.sections = (next.sections as any[]).map((s) => ({
      ...s,
      rows: Array.isArray(s.rows)
        ? s.rows.map((r: any) => ({ ...r, next_node_key: swap(r.next_node_key) }))
        : s.rows,
    }))
  }
  return next
}

function TriggerPanel() {
  const { state, setState, issues, canEdit } = useFlowEditor()
  const cfg = state.trigger_config ?? {}
  const set = (patch: Record<string, unknown>) =>
    setState((prev) => ({ ...prev, trigger_config: { ...prev.trigger_config, ...patch } }))
  const err = (path: string) => issueAt(issues, 'trigger', path)
  const meta = TRIGGER_META[state.trigger_type]
  const keywords = Array.isArray(cfg.keywords) ? (cfg.keywords as string[]) : []

  return (
    <section className="card-surface p-4">
      <h2 className="text-sm font-semibold">Trigger</h2>
      <p className="mb-3 text-xs text-muted-foreground">{meta?.blurb}</p>

      <div className="space-y-3">
        <SelectField
          label="Start this flow when"
          value={state.trigger_type}
          onChange={(v: FlowTriggerType) =>
            // Trigger configs share no fields, so carrying the old one
            // over would leave stale keys the validator complains about.
            setState((prev) => ({ ...prev, trigger_type: v, trigger_config: {} }))
          }
          options={FLOW_TRIGGER_TYPES.map((t) => ({ value: t, label: TRIGGER_META[t].label }))}
          disabled={!canEdit}
        />

        {state.trigger_type === 'keyword' && (
          <>
            <Field
              label="Keywords"
              hint="One per line. Matching is case-insensitive."
              error={err('keywords')}
            >
              <textarea
                className="input-field h-auto resize-none py-2 text-sm"
                rows={3}
                value={keywords.join('\n')}
                onChange={(e) =>
                  set({
                    keywords: e.target.value
                      .split('\n')
                      .map((k) => k.trim())
                      .filter(Boolean),
                  })
                }
                placeholder={'viewing\nbook a visit'}
                disabled={!canEdit}
              />
            </Field>
            <SelectField
              label="Match"
              value={(String(cfg.match_type ?? 'contains') || 'contains') as 'exact' | 'contains'}
              onChange={(v) => set({ match_type: v })}
              options={[
                { value: 'contains', label: 'Message contains the keyword' },
                { value: 'exact', label: 'Message is exactly the keyword' },
              ]}
              error={err('match_type')}
              disabled={!canEdit}
            />
          </>
        )}

        {state.trigger_type === 'schedule' && (
          <>
            <SelectField
              label="Frequency"
              value={(String(cfg.frequency ?? 'daily')) as 'hourly' | 'daily' | 'weekly'}
              onChange={(v) => set({ frequency: v })}
              options={[
                { value: 'hourly', label: 'Every hour' },
                { value: 'daily', label: 'Every day' },
                { value: 'weekly', label: 'Every week' },
              ]}
              error={err('frequency')}
              disabled={!canEdit}
            />
            {cfg.frequency !== 'hourly' && (
              <TextField
                label="Time (UTC)"
                value={String(cfg.time_of_day ?? '09:00')}
                onChange={(v) => set({ time_of_day: v })}
                placeholder="09:00"
                error={err('time_of_day')}
                disabled={!canEdit}
              />
            )}
            {cfg.frequency === 'weekly' && (
              <SelectField
                label="Day"
                value={String(cfg.day_of_week ?? 1)}
                onChange={(v) => set({ day_of_week: Number(v) })}
                options={[
                  { value: '0', label: 'Sunday' },
                  { value: '1', label: 'Monday' },
                  { value: '2', label: 'Tuesday' },
                  { value: '3', label: 'Wednesday' },
                  { value: '4', label: 'Thursday' },
                  { value: '5', label: 'Friday' },
                  { value: '6', label: 'Saturday' },
                ]}
                error={err('day_of_week')}
                disabled={!canEdit}
              />
            )}
            <SelectField
              label="Send to"
              value={(String(cfg.audience ?? 'all')) as 'all' | 'tagged'}
              onChange={(v) => set({ audience: v })}
              options={[
                { value: 'all', label: 'Every contact' },
                { value: 'tagged', label: 'Contacts with a tag' },
              ]}
              disabled={!canEdit}
            />
            {cfg.audience === 'tagged' && (
              <TextField
                label="Tag id"
                value={String(cfg.tag_id ?? '')}
                onChange={(v) => set({ tag_id: v })}
                error={err('tag_id')}
                disabled={!canEdit}
              />
            )}
          </>
        )}
      </div>
    </section>
  )
}

function FallbackPanel() {
  const { state, setState, canEdit } = useFlowEditor()
  const policy = state.fallback_policy
  const set = (patch: Record<string, unknown>) =>
    setState((prev) => ({ ...prev, fallback_policy: { ...prev.fallback_policy, ...patch } as any }))

  return (
    <section className="card-surface p-4">
      <h2 className="text-sm font-semibold">If the customer says something unexpected</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Applies when a reply matches none of the options on the current step.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Do this"
          value={policy.on_unknown_reply}
          onChange={(v) => set({ on_unknown_reply: v })}
          options={[
            { value: 'reprompt', label: 'Ask the question again' },
            { value: 'handoff', label: 'Hand off to a human right away' },
            { value: 'ignore', label: 'Ignore it and let the AI answer' },
          ]}
          disabled={!canEdit}
        />
        <NumberField
          label="Retries before giving up"
          value={policy.max_reprompts}
          onChange={(v) => set({ max_reprompts: v })}
          disabled={!canEdit || policy.on_unknown_reply !== 'reprompt'}
        />
        <SelectField
          label="After the last retry"
          value={policy.on_exhaust}
          onChange={(v) => set({ on_exhaust: v })}
          options={[
            { value: 'handoff', label: 'Hand off to a human' },
            { value: 'end', label: 'End the flow' },
          ]}
          disabled={!canEdit || policy.on_unknown_reply !== 'reprompt'}
        />
        <NumberField
          label="Abandon a silent run after (hours)"
          value={policy.on_timeout_hours}
          onChange={(v) => set({ on_timeout_hours: v })}
          disabled={!canEdit}
        />
      </div>
    </section>
  )
}
