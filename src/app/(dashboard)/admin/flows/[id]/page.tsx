'use client'

/**
 * Flow builder.
 *
 * Three panes: a node palette, the auto-laid-out canvas, and the inspector for
 * the selected node. Validation runs live against the same module the server
 * uses to gate activation, so the "Activate" button never surprises the author.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  History,
  Loader2,
  Pause,
  Play,
  Plus,
  Save,
  Settings2,
  Workflow,
  X,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { validateFlowForActivation } from '@/lib/flows/validate'
import type { FlowNodeRow, FlowNodeType, FlowRow, ValidationIssue } from '@/lib/flows/types'
import { DEFAULT_FALLBACK_POLICY } from '@/lib/flows/types'
import { NODE_META, NODE_TYPES, defaultConfig, slugify } from './node-meta'
import FlowCanvas from './canvas'
import Inspector from './inspector'
import { cn } from '@/lib/utils'

export default function FlowEditorPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const flowId = params.id

  const [flow, setFlow] = useState<FlowRow | null>(null)
  const [nodes, setNodes] = useState<FlowNodeRow[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [activating, setActivating] = useState(false)
  const [serverIssues, setServerIssues] = useState<ValidationIssue[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [dirty, setDirty] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/flows/${flowId}`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not load flow')
      setFlow(json.flow)
      setNodes(json.nodes || [])
      setSelected(json.flow?.entry_node_id || json.nodes?.[0]?.node_key || null)
      setDirty(false)
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not load flow', type: 'error', variant: 'compact' })
      router.push('/admin/flows')
    }
    setLoading(false)
  }, [flowId, router])

  useEffect(() => {
    load()
  }, [load])

  // Warn before losing unsaved edits.
  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const liveIssues = useMemo(
    () =>
      flow
        ? validateFlowForActivation(
            {
              name: flow.name,
              trigger_type: flow.trigger_type,
              trigger_config: flow.trigger_config || {},
              entry_node_id: flow.entry_node_id,
            },
            nodes
          )
        : [],
    [flow, nodes]
  )

  const issues = serverIssues.length ? serverIssues : liveIssues
  const errors = issues.filter((i) => i.severity === 'error')
  const warnings = issues.filter((i) => i.severity === 'warning')
  const selectedNode = nodes.find((n) => n.node_key === selected) || null

  function updateFlow(patch: Partial<FlowRow>) {
    setFlow((prev) => (prev ? { ...prev, ...patch } : prev))
    setDirty(true)
    setServerIssues([])
  }

  function updateNode(key: string, patch: Partial<FlowNodeRow>) {
    setNodes((prev) => {
      const next = prev.map((node) => (node.node_key === key ? { ...node, ...patch } : node))

      // Renaming a node must rewrite every edge that pointed at the old key,
      // otherwise the graph silently breaks.
      if (patch.node_key && patch.node_key !== key) {
        const rename = (value: unknown) => (value === key ? patch.node_key! : value)
        return next.map((node) => {
          const cfg = { ...(node.config as any) }
          if (cfg.next_node_key) cfg.next_node_key = rename(cfg.next_node_key)
          if (cfg.true_node_key) cfg.true_node_key = rename(cfg.true_node_key)
          if (cfg.false_node_key) cfg.false_node_key = rename(cfg.false_node_key)
          if (Array.isArray(cfg.buttons)) cfg.buttons = cfg.buttons.map((b: any) => ({ ...b, next_node_key: rename(b.next_node_key) }))
          if (Array.isArray(cfg.sections)) {
            cfg.sections = cfg.sections.map((s: any) => ({
              ...s,
              rows: (s.rows || []).map((r: any) => ({ ...r, next_node_key: rename(r.next_node_key) })),
            }))
          }
          return { ...node, config: cfg }
        })
      }
      return next
    })

    if (patch.node_key && patch.node_key !== key) {
      setSelected(patch.node_key)
      if (flow?.entry_node_id === key) updateFlow({ entry_node_id: patch.node_key })
    }
    setDirty(true)
    setServerIssues([])
  }

  function updateConfig(key: string, patch: Record<string, unknown>) {
    setNodes((prev) => prev.map((node) => (node.node_key === key ? { ...node, config: { ...node.config, ...patch } } : node)))
    setDirty(true)
    setServerIssues([])
  }

  function addNode(type: FlowNodeType) {
    const base = slugify(NODE_META[type].label)
    let key = base
    let n = 2
    while (nodes.some((node) => node.node_key === key)) key = `${base}_${n++}`

    const newNode: FlowNodeRow = { node_key: key, node_type: type, config: defaultConfig(type), position_x: 0, position_y: nodes.length * 120 }
    setNodes((prev) => [...prev, newNode])
    setSelected(key)
    setDirty(true)

    // First node added becomes the entry point automatically.
    if (!flow?.entry_node_id) updateFlow({ entry_node_id: key })
  }

  function removeNode(key: string) {
    setNodes((prev) =>
      prev
        .filter((node) => node.node_key !== key)
        // Clear any edge that pointed at the deleted node so the validator
        // reports "choose a target" rather than "target does not exist".
        .map((node) => {
          const cfg = { ...(node.config as any) }
          const clear = (value: unknown) => (value === key ? '' : value)
          if (cfg.next_node_key) cfg.next_node_key = clear(cfg.next_node_key)
          if (cfg.true_node_key) cfg.true_node_key = clear(cfg.true_node_key)
          if (cfg.false_node_key) cfg.false_node_key = clear(cfg.false_node_key)
          if (Array.isArray(cfg.buttons)) cfg.buttons = cfg.buttons.map((b: any) => ({ ...b, next_node_key: clear(b.next_node_key) }))
          if (Array.isArray(cfg.sections)) {
            cfg.sections = cfg.sections.map((s: any) => ({
              ...s,
              rows: (s.rows || []).map((r: any) => ({ ...r, next_node_key: clear(r.next_node_key) })),
            }))
          }
          return { ...node, config: cfg }
        })
    )
    if (flow?.entry_node_id === key) updateFlow({ entry_node_id: null })
    if (selected === key) setSelected(null)
    setDirty(true)
  }

  const save = useCallback(async () => {
    if (!flow) return false
    setSaving(true)
    try {
      const res = await fetch(`/api/flows/${flow.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: flow.name,
          description: flow.description,
          trigger_type: flow.trigger_type,
          trigger_config: flow.trigger_config,
          entry_node_id: flow.entry_node_id,
          fallback_policy: flow.fallback_policy,
          nodes,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not save flow')

      setFlow(json.flow)
      setNodes(json.nodes || [])
      setDirty(false)
      return true
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not save flow', type: 'error', variant: 'compact' })
      return false
    } finally {
      setSaving(false)
    }
  }, [flow, nodes])

  async function changeStatus(status: FlowRow['status']) {
    if (!flow) return
    setActivating(true)
    setServerIssues([])
    try {
      const saved = await save()
      if (!saved) return

      const res = await fetch(`/api/flows/${flow.id}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (json.issues) setServerIssues(json.issues)
        throw new Error(json.error || 'Could not update status')
      }

      setFlow(json.flow)
      addToast({
        title: status === 'active' ? 'Flow is live' : `Flow set to ${status}`,
        description: status === 'active' ? 'Incoming WhatsApp messages will now trigger this flow.' : undefined,
        type: 'success',
        variant: status === 'active' ? 'full' : 'compact',
      })
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not update flow', type: 'error', variant: 'compact' })
    } finally {
      setActivating(false)
    }
  }

  if (loading || !flow) {
    return (
      <div className="h-[60vh] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="-m-4 lg:-m-8 h-[calc(100vh-4rem)] flex flex-col bg-muted/20">
      {/* Toolbar */}
      <header className="h-16 shrink-0 border-b bg-card px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/admin/flows" className="p-2 rounded-md hover:bg-muted transition-colors shrink-0">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <Workflow className="w-4 h-4 text-primary shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <input
                value={flow.name}
                onChange={(e) => updateFlow({ name: e.target.value })}
                className="font-semibold text-sm bg-transparent outline-none min-w-0 focus:ring-1 focus:ring-ring rounded px-1 -ml-1"
              />
              <span
                className={cn(
                  'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border shrink-0',
                  flow.status === 'active'
                    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                    : 'bg-muted text-muted-foreground'
                )}
              >
                {flow.status}
              </span>
              {dirty && <span className="text-[10px] text-amber-600 shrink-0">Unsaved</span>}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {nodes.length} step{nodes.length === 1 ? '' : 's'} · {errors.length} error{errors.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link href={`/admin/flows/${flow.id}/runs`} className="btn-secondary h-9 px-3 text-xs">
            <History className="w-3.5 h-3.5 mr-1.5" /> Runs
          </Link>
          <button onClick={() => setSettingsOpen(true)} className="btn-secondary h-9 px-3 text-xs">
            <Settings2 className="w-3.5 h-3.5 mr-1.5" /> Trigger
          </button>
          <button onClick={save} disabled={saving} className="btn-secondary h-9 px-3 text-xs">
            {saving ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
            Save
          </button>
          {flow.status === 'active' ? (
            <button onClick={() => changeStatus('draft')} disabled={activating} className="btn-secondary h-9 px-3 text-xs">
              {activating ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Pause className="w-3.5 h-3.5 mr-1.5" />}
              Pause
            </button>
          ) : (
            <button
              onClick={() => changeStatus('active')}
              disabled={activating || errors.length > 0}
              title={errors.length > 0 ? 'Fix the errors below before activating' : undefined}
              className="btn-primary h-9 px-4 text-xs disabled:opacity-50"
            >
              {activating ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Play className="w-3.5 h-3.5 mr-1.5" />}
              Activate
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 min-h-0 flex">
        {/* Palette */}
        <aside className="hidden lg:flex w-56 shrink-0 flex-col border-r bg-card overflow-y-auto">
          <div className="p-3 border-b">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Add a step</p>
          </div>
          <div className="p-2 space-y-1">
            {NODE_TYPES.map((type) => {
              const meta = NODE_META[type]
              const Icon = meta.icon
              return (
                <button
                  key={type}
                  onClick={() => addNode(type)}
                  className="w-full flex items-center gap-2.5 rounded-lg p-2 text-left hover:bg-muted transition-colors group"
                >
                  <span
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: `${meta.color}1a` }}
                  >
                    <Icon className="w-4 h-4" style={{ color: meta.color }} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-medium truncate">{meta.label}</span>
                    <span className="block text-[10px] text-muted-foreground truncate">{meta.blurb}</span>
                  </span>
                  <Plus className="w-3.5 h-3.5 ml-auto text-muted-foreground opacity-0 group-hover:opacity-100 shrink-0" />
                </button>
              )
            })}
          </div>
        </aside>

        {/* Canvas */}
        <main className="flex-1 min-w-0 flex flex-col">
          {(errors.length > 0 || warnings.length > 0) && (
            <div
              className={cn(
                'shrink-0 border-b px-4 py-2 flex items-start gap-2 overflow-x-auto',
                errors.length ? 'bg-destructive/10' : 'bg-amber-500/10'
              )}
            >
              <AlertTriangle className={cn('w-4 h-4 shrink-0 mt-0.5', errors.length ? 'text-destructive' : 'text-amber-600')} />
              <div className="min-w-0 space-y-0.5">
                {[...errors, ...warnings].slice(0, 4).map((issue, i) => (
                  <button
                    key={i}
                    onClick={() => issue.node_key && setSelected(issue.node_key)}
                    className="block text-left text-[11.5px] hover:underline"
                  >
                    {issue.node_key && <span className="font-medium">{issue.node_key}: </span>}
                    {issue.message}
                  </button>
                ))}
                {issues.length > 4 && <p className="text-[11px] text-muted-foreground">+{issues.length - 4} more</p>}
              </div>
            </div>
          )}

          {errors.length === 0 && warnings.length === 0 && nodes.length > 0 && (
            <div className="shrink-0 border-b bg-emerald-500/10 px-4 py-2 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <p className="text-[11.5px] text-emerald-700 dark:text-emerald-400">
                This flow is valid and ready to activate.
              </p>
            </div>
          )}

          <div className="flex-1 min-h-0">
            <FlowCanvas nodes={nodes} entryKey={flow.entry_node_id} selected={selected} issues={issues} onSelect={setSelected} />
          </div>

          {/* Mobile palette */}
          <div className="lg:hidden shrink-0 border-t bg-card p-2 flex gap-1.5 overflow-x-auto">
            {NODE_TYPES.map((type) => (
              <button key={type} onClick={() => addNode(type)} className="btn-secondary h-8 px-2.5 text-[11px] shrink-0">
                <Plus className="w-3 h-3 mr-1" />
                {NODE_META[type].label}
              </button>
            ))}
          </div>
        </main>

        {/* Inspector */}
        <aside className="hidden xl:block w-[340px] shrink-0 border-l bg-card overflow-y-auto p-4">
          {selectedNode ? (
            <Inspector
              node={selectedNode}
              nodes={nodes}
              issues={issues}
              isEntry={flow.entry_node_id === selectedNode.node_key}
              onSetEntry={() =>
                updateFlow({ entry_node_id: flow.entry_node_id === selectedNode.node_key ? null : selectedNode.node_key })
              }
              updateNode={updateNode}
              updateConfig={updateConfig}
              removeNode={removeNode}
            />
          ) : (
            <div className="text-center py-16">
              <p className="text-xs text-muted-foreground">Select a node on the canvas to edit it.</p>
            </div>
          )}
        </aside>
      </div>

      {/* Mobile inspector */}
      {selectedNode && (
        <div className="xl:hidden fixed inset-x-0 bottom-0 z-40 max-h-[65vh] overflow-y-auto border-t bg-card p-4 shadow-2xl rounded-t-2xl">
          <div className="flex justify-end mb-2">
            <button onClick={() => setSelected(null)} className="p-1.5 rounded-md hover:bg-muted">
              <X className="w-4 h-4" />
            </button>
          </div>
          <Inspector
            node={selectedNode}
            nodes={nodes}
            issues={issues}
            isEntry={flow.entry_node_id === selectedNode.node_key}
            onSetEntry={() =>
              updateFlow({ entry_node_id: flow.entry_node_id === selectedNode.node_key ? null : selectedNode.node_key })
            }
            updateNode={updateNode}
            updateConfig={updateConfig}
            removeNode={removeNode}
          />
        </div>
      )}

      {settingsOpen && <TriggerDialog flow={flow} nodes={nodes} updateFlow={updateFlow} onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}

/** Trigger configuration + fallback policy. */
function TriggerDialog({
  flow,
  nodes,
  updateFlow,
  onClose,
}: {
  flow: FlowRow
  nodes: FlowNodeRow[]
  updateFlow: (patch: Partial<FlowRow>) => void
  onClose: () => void
}) {
  const triggerConfig = (flow.trigger_config || {}) as any
  const policy = { ...DEFAULT_FALLBACK_POLICY, ...((flow.fallback_policy || {}) as any) }
  const keywords = Array.isArray(triggerConfig.keywords) ? triggerConfig.keywords.join(', ') : ''

  const setPolicy = (patch: Record<string, unknown>) => updateFlow({ fallback_policy: { ...policy, ...patch } })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="popover-surface w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b flex items-center justify-between sticky top-0 bg-popover z-10">
          <h3 className="font-semibold">Trigger &amp; behaviour</h3>
          <button onClick={onClose} className="p-1 rounded-full hover:bg-muted">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Start this flow when…</label>
            <select
              className="input-field"
              value={flow.trigger_type}
              onChange={(e) => updateFlow({ trigger_type: e.target.value as FlowRow['trigger_type'] })}
            >
              <option value="keyword">A message contains a keyword</option>
              <option value="first_inbound_message">A contact messages for the first time</option>
              <option value="manual">Manually only</option>
            </select>
          </div>

          {flow.trigger_type === 'keyword' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Keywords</label>
                <input
                  className="input-field"
                  value={keywords}
                  placeholder="hi, hello, viewing, price"
                  onChange={(e) =>
                    updateFlow({
                      trigger_config: {
                        ...triggerConfig,
                        keywords: e.target.value.split(',').map((k) => k.trim()).filter(Boolean),
                      },
                    })
                  }
                />
                <p className="text-[11px] text-muted-foreground">Comma-separated. Matching is case-insensitive.</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Match style</label>
                <select
                  className="input-field"
                  value={triggerConfig.match_type || 'contains'}
                  onChange={(e) => updateFlow({ trigger_config: { ...triggerConfig, match_type: e.target.value } })}
                >
                  <option value="contains">Message contains the keyword</option>
                  <option value="exact">Message is exactly the keyword</option>
                </select>
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium">Entry node</label>
            <select className="input-field" value={flow.entry_node_id || ''} onChange={(e) => updateFlow({ entry_node_id: e.target.value || null })}>
              <option value="">Choose the first step…</option>
              {nodes.map((node) => (
                <option key={node.node_key} value={node.node_key}>
                  {node.node_key} · {NODE_META[node.node_type].label}
                </option>
              ))}
            </select>
          </div>

          <div className="h-px bg-border" />

          <div>
            <h4 className="text-xs font-semibold mb-1">If the customer replies with something unexpected</h4>
            <p className="text-[11px] text-muted-foreground mb-3">
              Applies when a reply doesn&apos;t match any button, row, or expected answer.
            </p>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Response</label>
                <select className="input-field" value={policy.on_unknown_reply} onChange={(e) => setPolicy({ on_unknown_reply: e.target.value })}>
                  <option value="reprompt">Ask again</option>
                  <option value="handoff">Hand off to a human</option>
                  <option value="end">End the flow</option>
                </select>
              </div>

              {policy.on_unknown_reply === 'reprompt' && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">Retry up to</label>
                    <input
                      className="input-field"
                      type="number"
                      min={0}
                      max={10}
                      value={policy.max_reprompts}
                      onChange={(e) => setPolicy({ max_reprompts: Number(e.target.value) })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">After retries run out</label>
                    <select className="input-field" value={policy.on_exhaust} onChange={(e) => setPolicy({ on_exhaust: e.target.value })}>
                      <option value="handoff">Hand off to a human</option>
                      <option value="end">End the flow</option>
                    </select>
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Abandon the run after (hours)</label>
                <input
                  className="input-field"
                  type="number"
                  min={1}
                  max={720}
                  value={policy.on_timeout_hours}
                  onChange={(e) => setPolicy({ on_timeout_hours: Number(e.target.value) })}
                />
                <p className="text-[11px] text-muted-foreground">
                  If the customer goes silent this long, the run is closed using the setting above.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="p-5 border-t flex justify-end bg-muted/30 sticky bottom-0">
          <button onClick={onClose} className="btn-primary">
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
