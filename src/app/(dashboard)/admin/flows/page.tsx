'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Archive,
  CalendarCheck,
  Home,
  HelpCircle,
  Loader2,
  MessageSquare,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Trash2,
  UserPlus,
  Workflow,
  X,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import type { FlowRow } from '@/lib/flows/types'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'

type TemplateSummary = {
  slug: string
  name: string
  description: string
  icon: 'MessageSquare' | 'HelpCircle' | 'UserPlus' | 'CalendarCheck' | 'Home'
  trigger_type: string
  node_count: number
}

const TemplateIcon = { MessageSquare, HelpCircle, UserPlus, CalendarCheck, Home }

const statusStyle: Record<string, { label: string; bg: string; color: string; border: string; icon: typeof PlayCircle }> = {
  active: { label: 'Active', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0', icon: PlayCircle },
  draft: { label: 'Draft', bg: 'var(--bg-raised)', color: 'var(--text-3)', border: 'hsl(var(--divider))', icon: PauseCircle },
  archived: { label: 'Archived', bg: '#f8fafc', color: '#64748b', border: '#e2e8f0', icon: Archive },
}

export default function FlowsPage() {
  const router = useRouter()
  const [flows, setFlows] = useState<FlowRow[]>([])
  const [templates, setTemplates] = useState<TemplateSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)

  // Global search: "Create new flow" opens the template picker on arrival.
  useDeepLinkAction({ new: () => setCreateOpen(true) })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [flowRes, templateRes] = await Promise.all([fetch('/api/flows'), fetch('/api/flows/templates')])
      const flowJson = await flowRes.json().catch(() => ({}))
      if (!flowRes.ok) throw new Error(flowJson.error || 'Could not load flows')
      setFlows(flowJson.flows || [])
      if (templateRes.ok) setTemplates(((await templateRes.json()).templates || []) as TemplateSummary[])
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not load flows', type: 'error', variant: 'compact' })
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function createFlow(templateSlug?: string) {
    if (!templateSlug && !newName.trim()) return
    setCreating(true)
    try {
      const res = await fetch('/api/flows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(templateSlug ? { template_slug: templateSlug } : { name: newName.trim(), trigger_type: 'keyword', trigger_config: { keywords: [] } }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not create flow')
      setCreateOpen(false)
      setNewName('')
      router.push(`/admin/flows/${json.flow.id}`)
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not create flow', type: 'error', variant: 'compact' })
    }
    setCreating(false)
  }

  async function deleteFlow(flow: FlowRow) {
    if (!window.confirm(`Delete “${flow.name}”? This cannot be undone.`)) return
    const previous = flows
    setFlows((items) => items.filter((item) => item.id !== flow.id))
    const res = await fetch(`/api/flows/${flow.id}`, { method: 'DELETE' })
    if (!res.ok) {
      setFlows(previous)
      addToast({ title: 'Could not delete flow', type: 'error', variant: 'compact' })
    }
  }

  if (loading) {
    return <div className="h-full flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--teal-600)' }} /></div>
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Flows</h1>
            <span className="badge" style={{ background: '#fffbeb', color: '#b45309', borderColor: '#fde68a' }}>Beta</span>
          </div>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Build stateful WhatsApp journeys with triggers, branches, buttons, lists, handoffs, and saved customer inputs.
          </p>
        </div>
        <button onClick={() => setCreateOpen(true)} className="btn-primary"><Plus className="w-4 h-4" /> New flow</button>
      </header>

      {flows.length === 0 ? (
        <div className="card-surface p-10 text-center">
          <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
            <Workflow className="w-7 h-7" style={{ color: 'var(--teal-600)' }} />
          </div>
          <h2 className="text-[16px] font-semibold mt-4" style={{ color: 'var(--text-1)' }}>Create your first customer flow</h2>
          <p className="text-[13px] mt-2 max-w-lg mx-auto" style={{ color: 'var(--text-3)', lineHeight: 1.6 }}>
            Start from a blank automation canvas or clone a template for lead qualification, viewing bookings, and FAQs.
          </p>
          <button onClick={() => setCreateOpen(true)} className="btn-primary mt-5"><Plus className="w-4 h-4" /> New flow</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {flows.map((flow) => <FlowCard key={flow.id} flow={flow} onEdit={() => router.push(`/admin/flows/${flow.id}`)} onDelete={() => deleteFlow(flow)} />)}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,23,42,0.45)' }}>
          <div className="card-raised w-full max-w-4xl max-h-[90vh] overflow-y-auto animate-slide-up">
            <div className="p-5 border-b flex items-start justify-between" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div>
                <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text-1)' }}>Create flow</h2>
                <p className="text-[12.5px] mt-1" style={{ color: 'var(--text-3)' }}>Pick a template or start with a blank workflow.</p>
              </div>
              <button onClick={() => setCreateOpen(false)} className="btn-secondary !p-2"><X className="w-4 h-4" /></button>
            </div>

            <div className="p-5 space-y-5">
              {templates.length > 0 && (
                <div>
                  <div className="text-[13px] font-semibold mb-3" style={{ color: 'var(--text-1)' }}>Templates</div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {templates.map((template) => {
                      const Icon = TemplateIcon[template.icon]
                      return (
                        <button key={template.slug} disabled={creating} onClick={() => createFlow(template.slug)} className="text-left rounded-xl p-4 transition-all hover:-translate-y-0.5 disabled:opacity-60" style={{ border: '1px solid hsl(var(--divider))', background: 'var(--bg-surface)' }}>
                          <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ background: 'var(--teal-50)' }}>
                            <Icon className="w-5 h-5" style={{ color: 'var(--teal-600)' }} />
                          </div>
                          <div className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{template.name}</div>
                          <p className="text-[12px] mt-1" style={{ color: 'var(--text-3)', lineHeight: 1.5 }}>{template.description}</p>
                          <div className="text-[10.5px] mt-3" style={{ color: 'var(--text-4)' }}>{template.node_count} nodes · {template.trigger_type.replaceAll('_', ' ')}</div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-xl p-4" style={{ background: 'var(--bg-raised)', border: '1px solid hsl(var(--divider))' }}>
                <div className="text-[13px] font-semibold mb-2" style={{ color: 'var(--text-1)' }}>Blank flow</div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} className="input-field" placeholder="e.g. Buyer qualification" onKeyDown={(e) => e.key === 'Enter' && createFlow()} />
                  <button onClick={() => createFlow()} disabled={creating || !newName.trim()} className="btn-primary sm:w-auto w-full">
                    {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    Create blank
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function FlowCard({ flow, onEdit, onDelete }: { flow: FlowRow; onEdit: () => void; onDelete: () => void }) {
  const style = statusStyle[flow.status] || statusStyle.draft
  const StatusIcon = style.icon
  const keywords = Array.isArray(flow.trigger_config?.keywords) ? flow.trigger_config.keywords.join(', ') : ''

  return (
    <div className="card-surface p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Workflow className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
            <h2 className="text-[14px] font-semibold truncate" style={{ color: 'var(--text-1)' }}>{flow.name}</h2>
          </div>
          <p className="text-[12px] line-clamp-2" style={{ color: 'var(--text-3)', lineHeight: 1.5 }}>{flow.description || 'No description yet.'}</p>
        </div>
        <span className="badge shrink-0" style={{ background: style.bg, color: style.color, borderColor: style.border }}><StatusIcon className="w-3 h-3" /> {style.label}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-[12px]">
        <div className="rounded-lg p-3" style={{ background: 'var(--bg-raised)' }}>
          <div style={{ color: 'var(--text-4)' }}>Trigger</div>
          <div className="font-medium mt-1 capitalize" style={{ color: 'var(--text-1)' }}>{flow.trigger_type.replaceAll('_', ' ')}</div>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg-raised)' }}>
          <div style={{ color: 'var(--text-4)' }}>Runs</div>
          <div className="font-medium mt-1" style={{ color: 'var(--text-1)' }}>{flow.execution_count || 0}</div>
        </div>
      </div>

      {keywords && <div className="text-[11.5px] truncate" style={{ color: 'var(--text-3)' }}>Keywords: {keywords}</div>}

      <div className="flex gap-2 mt-auto">
        <button onClick={onEdit} className="btn-primary flex-1"><Pencil className="w-4 h-4" /> Edit</button>
        <button onClick={onDelete} className="btn-secondary !px-3"><Trash2 className="w-4 h-4" /></button>
      </div>
    </div>
  )
}
