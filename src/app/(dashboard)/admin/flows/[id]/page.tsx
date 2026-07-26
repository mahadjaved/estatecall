'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  GitFork,
  Handshake,
  Inbox,
  ListChecks,
  Loader2,
  MessageCircle,
  MousePointerClick,
  Paperclip,
  Play,
  Plus,
  Save,
  Tag,
  Trash2,
  Workflow,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { validateFlowForActivation } from '@/lib/flows/validate'
import type { FlowNodeRow, FlowNodeType, FlowRow, ValidationIssue } from '@/lib/flows/types'

const NODE_META: Record<FlowNodeType, { label: string; icon: any; color: string; blurb: string }> = {
  start: { label: 'Start', icon: Play, color: '#059669', blurb: 'Entry marker' },
  send_message: { label: 'Send message', icon: MessageCircle, color: '#4f46e5', blurb: 'Plain WhatsApp text' },
  send_buttons: { label: 'Send buttons', icon: MousePointerClick, color: '#2563eb', blurb: 'Up to 3 quick replies' },
  send_list: { label: 'Send list', icon: ListChecks, color: '#7c3aed', blurb: 'Menu with sections and rows' },
  send_media: { label: 'Send media', icon: Paperclip, color: '#0891b2', blurb: 'Image, video, or document' },
  collect_input: { label: 'Collect input', icon: Inbox, color: '#0d9488', blurb: 'Ask and save reply' },
  condition: { label: 'If / else', icon: GitFork, color: '#d97706', blurb: 'Branch by variable' },
  set_tag: { label: 'Tag contact', icon: Tag, color: '#db2777', blurb: 'Add/remove contact tag' },
  handoff: { label: 'Handoff', icon: Handshake, color: '#ea580c', blurb: 'Pause bot for a human' },
  end: { label: 'End', icon: CheckCircle2, color: '#64748b', blurb: 'Complete the flow' },
}
const NODE_TYPES = Object.keys(NODE_META).filter((t) => t !== 'start') as FlowNodeType[]

function defaultConfig(type: FlowNodeType): Record<string, unknown> {
  switch (type) {
    case 'send_message': return { text: 'Thanks for your message.', next_node_key: '' }
    case 'send_buttons': return { text: 'Choose an option:', buttons: [{ reply_id: 'option_1', title: 'Option 1', next_node_key: '' }] }
    case 'send_list': return { text: 'Choose from the list:', button_label: 'Open menu', sections: [{ title: 'Options', rows: [{ reply_id: 'row_1', title: 'Option 1', description: '', next_node_key: '' }] }] }
    case 'send_media': return { media_type: 'image', media_url: '', caption: '', next_node_key: '' }
    case 'collect_input': return { prompt: 'What should we know?', variable_name: 'answer', next_node_key: '' }
    case 'condition': return { variable_name: 'answer', operator: 'contains', value: '', true_node_key: '', false_node_key: '' }
    case 'set_tag': return { action: 'add', tag: 'qualified', next_node_key: '' }
    case 'handoff': return { message: 'A team member will continue from here.' }
    case 'end': return { message: 'Thanks — this conversation is complete.' }
    default: return { next_node_key: '' }
  }
}

function slugify(input: string) {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'node'
}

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
  const [issues, setIssues] = useState<ValidationIssue[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/flows/${flowId}`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not load flow')
      setFlow(json.flow)
      setNodes(json.nodes || [])
      setSelected(json.nodes?.[0]?.node_key || null)
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not load flow', type: 'error', variant: 'compact' })
      router.push('/admin/flows')
    }
    setLoading(false)
  }, [flowId, router])

  useEffect(() => { load() }, [load])

  const liveIssues = useMemo(() => flow ? validateFlowForActivation({ name: flow.name, trigger_type: flow.trigger_type, trigger_config: flow.trigger_config || {}, entry_node_id: flow.entry_node_id }, nodes) : [], [flow, nodes])
  const selectedNode = nodes.find((node) => node.node_key === selected) || null

  function updateFlow(patch: Partial<FlowRow>) { setFlow((prev) => prev ? { ...prev, ...patch } : prev) }
  function updateNode(key: string, patch: Partial<FlowNodeRow>) { setNodes((prev) => prev.map((node) => node.node_key === key ? { ...node, ...patch } : node)) }
  function updateConfig(key: string, patch: Record<string, unknown>) { setNodes((prev) => prev.map((node) => node.node_key === key ? { ...node, config: { ...node.config, ...patch } } : node)) }

  function addNode(type: FlowNodeType) {
    const base = slugify(NODE_META[type].label)
    let key = base
    let i = 2
    while (nodes.some((node) => node.node_key === key)) key = `${base}_${i++}`
    const newNode: FlowNodeRow = { node_key: key, node_type: type, config: defaultConfig(type), position_x: 0, position_y: nodes.length * 120 }
    setNodes((prev) => [...prev, newNode])
    setSelected(key)
    if (!flow?.entry_node_id) updateFlow({ entry_node_id: key } as Partial<FlowRow>)
  }

  function removeNode(key: string) {
    setNodes((prev) => prev.filter((node) => node.node_key !== key))
    if (flow?.entry_node_id === key) updateFlow({ entry_node_id: null } as Partial<FlowRow>)
    if (selected === key) setSelected(null)
  }

  async function save() {
    if (!flow) return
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
      addToast({ title: 'Flow saved', type: 'success', variant: 'compact' })
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not save flow', type: 'error', variant: 'compact' })
    }
    setSaving(false)
  }

  async function changeStatus(status: FlowRow['status']) {
    if (!flow) return
    setActivating(true)
    setIssues([])
    try {
      await save()
      const res = await fetch(`/api/flows/${flow.id}/activate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (json.issues) setIssues(json.issues)
        throw new Error(json.error || 'Could not update status')
      }
      setFlow(json.flow)
      addToast({ title: status === 'active' ? 'Flow activated' : `Flow set to ${status}`, type: 'success', variant: 'compact' })
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not update flow', type: 'error', variant: 'compact' })
    }
    setActivating(false)
  }

  if (loading || !flow) return <div className="h-full flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--teal-600)' }} /></div>

  const errors = (issues.length ? issues : liveIssues).filter((issue) => issue.severity === 'error')
  const warnings = (issues.length ? issues : liveIssues).filter((issue) => issue.severity === 'warning')

  return (
    <div className="-m-4 lg:-m-6 h-[calc(100vh-65px)] flex flex-col bg-[var(--bg-page)]">
      <div className="h-16 border-b px-4 lg:px-6 flex items-center justify-between gap-3" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)' }}>
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/admin/flows" className="btn-secondary !p-2"><ArrowLeft className="w-4 h-4" /></Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Workflow className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
              <input value={flow.name} onChange={(e) => updateFlow({ name: e.target.value } as Partial<FlowRow>)} className="font-semibold text-[15px] bg-transparent focus:outline-none min-w-0" style={{ color: 'var(--text-1)' }} />
              <span className="badge capitalize" style={{ background: flow.status === 'active' ? '#ecfdf5' : 'var(--bg-raised)', color: flow.status === 'active' ? '#047857' : 'var(--text-3)', borderColor: flow.status === 'active' ? '#a7f3d0' : 'var(--border)' }}>{flow.status}</span>
            </div>
            <div className="text-[11.5px]" style={{ color: 'var(--text-4)' }}>Flow builder · nodes, trigger, validation, activation</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={save} disabled={saving} className="btn-secondary">{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save</button>
          {flow.status === 'active' ? (
            <button onClick={() => changeStatus('draft')} disabled={activating} className="btn-secondary">Pause</button>
          ) : (
            <button onClick={() => changeStatus('active')} disabled={activating} className="btn-primary">{activating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Activate</button>
          )}
        </div>
      </div>

      <div className="flex-1 grid grid-cols-1 xl:grid-cols-[280px_minmax(0,1fr)_360px] overflow-hidden">
        <aside className="hidden xl:block border-r overflow-y-auto p-4" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)' }}>
          <div className="text-[12px] font-semibold mb-3" style={{ color: 'var(--text-1)' }}>Add step</div>
          <div className="space-y-2">
            {NODE_TYPES.map((type) => {
              const meta = NODE_META[type]
              const Icon = meta.icon
              return <button key={type} onClick={() => addNode(type)} className="w-full flex gap-3 text-left rounded-xl p-3 hover:bg-[var(--bg-raised)] transition-colors" style={{ border: '1px solid var(--border)' }}><NodeIcon type={type} /><div><div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)' }}>{meta.label}</div><div className="text-[11px]" style={{ color: 'var(--text-3)' }}>{meta.blurb}</div></div></button>
            })}
          </div>
        </aside>

        <main className="overflow-y-auto p-4 lg:p-6">
          <div className="max-w-4xl mx-auto space-y-4">
            <TriggerPanel flow={flow} updateFlow={updateFlow} nodes={nodes} />

            {(errors.length > 0 || warnings.length > 0) && <ValidationPanel errors={errors} warnings={warnings} onSelect={(key) => setSelected(key)} />}

            <div className="xl:hidden card-surface p-4">
              <div className="text-[12px] font-semibold mb-3" style={{ color: 'var(--text-1)' }}>Add step</div>
              <div className="flex flex-wrap gap-2">{NODE_TYPES.map((type) => <button key={type} onClick={() => addNode(type)} className="btn-secondary"><Plus className="w-3.5 h-3.5" />{NODE_META[type].label}</button>)}</div>
            </div>

            <div className="space-y-3">
              {nodes.length === 0 ? (
                <div className="card-surface p-10 text-center"><Workflow className="w-9 h-9 mx-auto" style={{ color: 'var(--text-4)' }} /><p className="text-[13px] mt-3" style={{ color: 'var(--text-3)' }}>No nodes yet. Add a step from the left rail to start the flow.</p></div>
              ) : nodes.map((node, index) => <NodeCard key={node.node_key} node={node} index={index} selected={selected === node.node_key} onClick={() => setSelected(node.node_key)} onRemove={() => removeNode(node.node_key)} />)}
            </div>
          </div>
        </main>

        <aside className="border-l overflow-y-auto p-4" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)' }}>
          {selectedNode ? <Inspector node={selectedNode} nodes={nodes} updateNode={updateNode} updateConfig={updateConfig} removeNode={removeNode} /> : <div className="text-[13px]" style={{ color: 'var(--text-3)' }}>Select a node to edit its settings.</div>}
        </aside>
      </div>
    </div>
  )
}

function NodeIcon({ type }: { type: FlowNodeType }) {
  const meta = NODE_META[type]
  const Icon = meta.icon
  return <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${meta.color}18` }}><Icon className="w-4.5 h-4.5" style={{ color: meta.color }} /></div>
}

function TriggerPanel({ flow, updateFlow, nodes }: { flow: FlowRow; updateFlow: (patch: Partial<FlowRow>) => void; nodes: FlowNodeRow[] }) {
  const keywords = Array.isArray(flow.trigger_config?.keywords) ? flow.trigger_config.keywords.join(', ') : ''
  return <div className="card-surface p-5"><div className="flex items-center gap-2 mb-4"><Workflow className="w-4 h-4" style={{ color: 'var(--teal-600)' }} /><h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Trigger and entry</h2></div><div className="grid grid-cols-1 md:grid-cols-3 gap-3"><div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Trigger type</label><select className="input-field" value={flow.trigger_type} onChange={(e) => updateFlow({ trigger_type: e.target.value as FlowRow['trigger_type'] })}><option value="keyword">Keyword</option><option value="first_inbound_message">First inbound message</option><option value="manual">Manual only</option></select></div><div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Entry node</label><select className="input-field" value={flow.entry_node_id || ''} onChange={(e) => updateFlow({ entry_node_id: e.target.value || null })}><option value="">Choose node</option>{nodes.map((node) => <option key={node.node_key} value={node.node_key}>{node.node_key}</option>)}</select></div><div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Keywords</label><input className="input-field" disabled={flow.trigger_type !== 'keyword'} value={keywords} onChange={(e) => updateFlow({ trigger_config: { ...flow.trigger_config, keywords: e.target.value.split(',').map((k) => k.trim()).filter(Boolean) } })} placeholder="hi, viewing, price" /></div></div></div>
}

function ValidationPanel({ errors, warnings, onSelect }: { errors: ValidationIssue[]; warnings: ValidationIssue[]; onSelect: (key: string) => void }) {
  return <div className="rounded-xl p-4" style={{ background: errors.length ? '#fef2f2' : '#fffbeb', border: `1px solid ${errors.length ? '#fecaca' : '#fde68a'}` }}><div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: errors.length ? '#b91c1c' : '#b45309' }}><AlertTriangle className="w-4 h-4" /> {errors.length} errors · {warnings.length} warnings</div><div className="mt-2 space-y-1">{[...errors, ...warnings].map((issue, i) => <button key={i} onClick={() => issue.node_key && onSelect(issue.node_key)} className="block text-left text-[12px]" style={{ color: 'var(--text-2)' }}>{issue.node_key ? `${issue.node_key}: ` : ''}{issue.message}</button>)}</div></div>
}

function NodeCard({ node, index, selected, onClick, onRemove }: { node: FlowNodeRow; index: number; selected: boolean; onClick: () => void; onRemove: () => void }) {
  const meta = NODE_META[node.node_type]
  return <button onClick={onClick} className="w-full card-surface p-4 text-left transition-all" style={{ borderColor: selected ? 'var(--teal-400)' : 'var(--border)', boxShadow: selected ? '0 0 0 3px rgba(99,102,241,0.12)' : undefined }}><div className="flex items-center gap-3"><div className="text-[11px] font-bold" style={{ color: 'var(--text-4)' }}>{String(index + 1).padStart(2, '0')}</div><NodeIcon type={node.node_type} /><div className="flex-1 min-w-0"><div className="flex items-center gap-2"><span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{node.node_key}</span><span className="text-[10px] font-bold uppercase" style={{ color: meta.color }}>{meta.label}</span></div><div className="text-[12px] truncate mt-0.5" style={{ color: 'var(--text-3)' }}>{summary(node)}</div></div><ChevronRight className="w-4 h-4" style={{ color: 'var(--text-4)' }} /><span onClick={(e) => { e.stopPropagation(); onRemove() }} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-red-50"><Trash2 className="w-4 h-4" style={{ color: '#dc2626' }} /></span></div></button>
}

function summary(node: FlowNodeRow) {
  const cfg: any = node.config || {}
  return cfg.text || cfg.prompt || cfg.message || cfg.caption || cfg.tag || NODE_META[node.node_type].blurb
}

function Inspector({ node, nodes, updateNode, updateConfig, removeNode }: { node: FlowNodeRow; nodes: FlowNodeRow[]; updateNode: (key: string, patch: Partial<FlowNodeRow>) => void; updateConfig: (key: string, patch: Record<string, unknown>) => void; removeNode: (key: string) => void }) {
  const cfg: any = node.config || {}
  const targets = nodes.filter((n) => n.node_key !== node.node_key)
  const input = (label: string, key: string, placeholder = '') => <div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>{label}</label><input className="input-field" value={String(cfg[key] || '')} placeholder={placeholder} onChange={(e) => updateConfig(node.node_key, { [key]: e.target.value })} /></div>
  const text = (label: string, key: string, placeholder = '') => <div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>{label}</label><textarea className="input-field resize-none" rows={3} value={String(cfg[key] || '')} placeholder={placeholder} onChange={(e) => updateConfig(node.node_key, { [key]: e.target.value })} /></div>
  const next = (label = 'Next node', key = 'next_node_key') => <div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>{label}</label><select className="input-field" value={String(cfg[key] || '')} onChange={(e) => updateConfig(node.node_key, { [key]: e.target.value })}><option value="">Choose target</option>{targets.map((target) => <option key={target.node_key} value={target.node_key}>{target.node_key}</option>)}</select></div>

  return <div className="space-y-4"><div className="flex items-center gap-3"><NodeIcon type={node.node_type} /><div><div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>{NODE_META[node.node_type].label}</div><div className="text-[11.5px]" style={{ color: 'var(--text-3)' }}>{NODE_META[node.node_type].blurb}</div></div></div><div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Node key</label><input className="input-field" value={node.node_key} onChange={(e) => updateNode(node.node_key, { node_key: slugify(e.target.value) })} /></div>{renderConfig(node, cfg, input, text, next, updateConfig, targets)}<button onClick={() => removeNode(node.node_key)} className="btn-secondary w-full" style={{ color: '#dc2626' }}><Trash2 className="w-4 h-4" /> Delete node</button></div>
}

function renderConfig(node: FlowNodeRow, cfg: any, input: any, text: any, next: any, updateConfig: any, targets: FlowNodeRow[]) {
  if (node.node_type === 'send_message') return <>{text('Message', 'text')}{next()}</>
  if (node.node_type === 'collect_input') return <>{text('Question prompt', 'prompt')}{input('Save answer as variable', 'variable_name', 'budget')}{next()}</>
  if (node.node_type === 'send_media') return <>{input('Media URL', 'media_url')}{input('Caption', 'caption')}{next()}</>
  if (node.node_type === 'condition') return <>{input('Variable name', 'variable_name')}{input('Contains value', 'value')}{next('If true', 'true_node_key')}{next('If false', 'false_node_key')}</>
  if (node.node_type === 'set_tag') return <>{input('Tag', 'tag')}{next()}</>
  if (node.node_type === 'handoff' || node.node_type === 'end') return <>{text('Message', 'message')}</>
  if (node.node_type === 'send_buttons') {
    const buttons = Array.isArray(cfg.buttons) ? cfg.buttons : []
    return <>{text('Message', 'text')}<div className="space-y-2"><div className="text-[12px] font-medium" style={{ color: 'var(--text-2)' }}>Buttons</div>{buttons.map((button: any, i: number) => <div key={i} className="rounded-lg p-3 space-y-2" style={{ border: '1px solid var(--border)' }}><input className="input-field" value={button.title || ''} placeholder="Button title" onChange={(e) => { const nextButtons = [...buttons]; nextButtons[i] = { ...button, title: e.target.value, reply_id: slugify(e.target.value || `button_${i + 1}`) }; updateConfig(node.node_key, { buttons: nextButtons }) }} /><select className="input-field" value={button.next_node_key || ''} onChange={(e) => { const nextButtons = [...buttons]; nextButtons[i] = { ...button, next_node_key: e.target.value }; updateConfig(node.node_key, { buttons: nextButtons }) }}><option value="">Choose target</option>{targets.map((target) => <option key={target.node_key} value={target.node_key}>{target.node_key}</option>)}</select></div>)}<button className="btn-secondary w-full" onClick={() => updateConfig(node.node_key, { buttons: [...buttons, { reply_id: `button_${buttons.length + 1}`, title: `Option ${buttons.length + 1}`, next_node_key: '' }] })}><Plus className="w-4 h-4" /> Add button</button></div></>
  }
  if (node.node_type === 'send_list') {
    const sections = Array.isArray(cfg.sections) ? cfg.sections : [{ title: 'Options', rows: [] }]
    const rows = sections[0]?.rows || []
    return <>{text('Message', 'text')}{input('Button label', 'button_label')}<div className="space-y-2"><div className="text-[12px] font-medium" style={{ color: 'var(--text-2)' }}>Rows</div>{rows.map((row: any, i: number) => <div key={i} className="rounded-lg p-3 space-y-2" style={{ border: '1px solid var(--border)' }}><input className="input-field" value={row.title || ''} placeholder="Row title" onChange={(e) => { const nextRows = [...rows]; nextRows[i] = { ...row, title: e.target.value, reply_id: slugify(e.target.value || `row_${i + 1}`) }; updateConfig(node.node_key, { sections: [{ ...sections[0], rows: nextRows }] }) }} /><select className="input-field" value={row.next_node_key || ''} onChange={(e) => { const nextRows = [...rows]; nextRows[i] = { ...row, next_node_key: e.target.value }; updateConfig(node.node_key, { sections: [{ ...sections[0], rows: nextRows }] }) }}><option value="">Choose target</option>{targets.map((target) => <option key={target.node_key} value={target.node_key}>{target.node_key}</option>)}</select></div>)}<button className="btn-secondary w-full" onClick={() => updateConfig(node.node_key, { sections: [{ ...sections[0], rows: [...rows, { reply_id: `row_${rows.length + 1}`, title: `Option ${rows.length + 1}`, next_node_key: '' }] }] })}><Plus className="w-4 h-4" /> Add row</button></div></>
  }
  return null
}
