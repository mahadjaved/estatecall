'use client'

import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  Copy,
  Loader2,
  Pencil,
  Play,
  Plus,
  ScrollText,
  Trash2,
  Zap,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { relativeTime, triggerMeta } from '@/lib/automations/meta'
import { AUTOMATION_TEMPLATES, TEMPLATE_ORDER } from '@/lib/automations/templates'
import AutomationBuilder, { emptyDraft, toDraftSteps } from './builder'
import LogsPanel from './logs-panel'
import { EmptyState, MetaIcon, StatusPill, Toggle } from './ui'
import type { Automation, CustomFieldRef, DraftAutomation, RunStat, TagRef } from './types'

type View =
  | { mode: 'list' }
  | { mode: 'builder'; draft: DraftAutomation }
  | { mode: 'logs'; automation: Automation }

export default function AutomationsPage() {
  const [automations, setAutomations] = useState<Automation[] | null>(null)
  const [stats, setStats] = useState<Record<string, RunStat>>({})
  const [tags, setTags] = useState<TagRef[]>([])
  const [customFields, setCustomFields] = useState<CustomFieldRef[]>([])
  const [view, setView] = useState<View>({ mode: 'list' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Automation | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/automations')
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(res.status === 401 ? 'Sign in to manage automations.' : data.error || 'Could not load automations.')
        setAutomations([])
        return
      }
      const data = await res.json()
      setAutomations(data.automations || [])
      setStats(data.stats || {})
      setError(null)
    } catch {
      setError('Could not reach the server.')
      setAutomations([])
    }
  }, [])

  const loadRefs = useCallback(async () => {
    try {
      const [tagRes, fieldRes] = await Promise.all([
        fetch('/api/crm/tags'),
        fetch('/api/crm/custom-fields'),
      ])
      if (tagRes.ok) setTags((await tagRes.json()).tags || [])
      if (fieldRes.ok) setCustomFields((await fieldRes.json()).custom_fields || [])
    } catch {
      /* the builder degrades gracefully without these */
    }
  }, [])

  useEffect(() => {
    load()
    loadRefs()
  }, [load, loadRefs])

  const toggleActive = async (automation: Automation, next: boolean) => {
    setAutomations((prev) => prev?.map((a) => (a.id === automation.id ? { ...a, is_active: next } : a)) ?? prev)
    const res = await fetch(`/api/automations/${automation.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: next }),
    })
    if (!res.ok) {
      // Roll back, and surface why activation was refused.
      setAutomations((prev) => prev?.map((a) => (a.id === automation.id ? { ...a, is_active: !next } : a)) ?? prev)
      const data = await res.json().catch(() => ({}))
      const first = Array.isArray(data.issues) && data.issues[0]?.message
      addToast({
        title: data.error || 'Could not update the automation',
        description: first || undefined,
        type: 'error',
      })
      return
    }
    addToast({ title: next ? 'Automation is live' : 'Automation paused', type: 'success', variant: 'compact' })
    load()
  }

  const openEditor = async (automation: Automation) => {
    setBusy(automation.id)
    try {
      const res = await fetch(`/api/automations/${automation.id}`)
      if (!res.ok) {
        addToast({ title: 'Could not open the automation', type: 'error', variant: 'compact' })
        setBusy(null)
        return
      }
      const { automation: full } = await res.json()
      setView({
        mode: 'builder',
        draft: {
          id: full.id,
          name: full.name,
          description: full.description || '',
          trigger_type: full.trigger_type,
          trigger_config: full.trigger_config || {},
          is_active: full.is_active,
          stop_ai_reply: full.stop_ai_reply,
          steps: toDraftSteps(full.steps || []),
        },
      })
    } catch {
      addToast({ title: 'Network error', type: 'error', variant: 'compact' })
    }
    setBusy(null)
  }

  const duplicate = async (automation: Automation) => {
    setBusy(automation.id)
    const res = await fetch(`/api/automations/${automation.id}/duplicate`, { method: 'POST' })
    setBusy(null)
    if (!res.ok) {
      addToast({ title: 'Could not duplicate', type: 'error', variant: 'compact' })
      return
    }
    addToast({ title: 'Duplicated as a paused draft', type: 'success', variant: 'compact' })
    load()
  }

  const testRun = async (automation: Automation) => {
    setBusy(automation.id)
    try {
      const res = await fetch(`/api/automations/${automation.id}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const data = await res.json()
      if (!res.ok) {
        addToast({ title: 'Test run did not fire', description: data.error, type: 'error' })
      } else {
        addToast({
          title: 'Test run finished',
          description: 'Open the run log to see each step.',
          type: data.log?.status === 'failed' ? 'warning' : 'success',
        })
        load()
      }
    } catch {
      addToast({ title: 'Network error', type: 'error', variant: 'compact' })
    }
    setBusy(null)
  }

  const remove = async () => {
    if (!confirmDelete) return
    const target = confirmDelete
    setConfirmDelete(null)
    setAutomations((prev) => prev?.filter((a) => a.id !== target.id) ?? prev)
    const res = await fetch(`/api/automations/${target.id}`, { method: 'DELETE' })
    if (!res.ok) {
      addToast({ title: 'Could not delete', type: 'error', variant: 'compact' })
      load()
      return
    }
    addToast({ title: 'Automation deleted', type: 'success', variant: 'compact' })
  }

  const startFromTemplate = (slug: string) => {
    const template = AUTOMATION_TEMPLATES[slug as keyof typeof AUTOMATION_TEMPLATES]
    if (!template) return
    // Seeds are flat (parent_index / branch); fold them into the nested
    // shape the builder edits.
    const nested: Array<{ step_type: string; step_config: Record<string, unknown>; branches: { yes: never[]; no: never[] } }> = []
    const byIndex: Array<{ step_type: string; step_config: Record<string, unknown>; branches: { yes: never[]; no: never[] } }> = []
    template.steps.forEach((seed) => {
      const node = {
        step_type: seed.step_type,
        step_config: (seed.step_config || {}) as Record<string, unknown>,
        branches: { yes: [] as never[], no: [] as never[] },
      }
      byIndex.push(node)
      if (seed.parent_index == null) nested.push(node)
      else {
        const parent = byIndex[seed.parent_index]
        if (parent) (parent.branches[(seed.branch ?? 'yes') as 'yes' | 'no'] as unknown[]).push(node)
        else nested.push(node)
      }
    })

    setView({
      mode: 'builder',
      draft: {
        name: template.name,
        description: template.description,
        trigger_type: template.trigger_type,
        trigger_config: { ...template.trigger_config },
        is_active: false,
        stop_ai_reply: true,
        steps: toDraftSteps(nested),
      },
    })
  }

  if (view.mode === 'builder') {
    return (
      <AutomationBuilder
        initial={view.draft}
        tags={tags}
        customFields={customFields}
        onBack={() => setView({ mode: 'list' })}
        onSaved={() => {
          setView({ mode: 'list' })
          load()
        }}
      />
    )
  }

  if (view.mode === 'logs') {
    return <LogsPanel automation={view.automation} onBack={() => setView({ mode: 'list' })} />
  }

  const showTemplates = (automations?.length ?? 0) < 3

  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="animate-fade-in">
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '14px',
          marginBottom: '18px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>
            Automations
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)', maxWidth: '620px', lineHeight: 1.6 }}>
            Rules that run on your WhatsApp inbox — reply instantly, tag and qualify leads, route threads to the right
            person, and keep the CRM in step without anyone lifting a finger.
          </p>
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setView({ mode: 'builder', draft: emptyDraft() })}
        >
          <Plus className="w-4 h-4" />
          New automation
        </button>
      </div>

      {error && (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            fontSize: '13px',
            marginBottom: '16px',
            lineHeight: 1.6,
          }}
        >
          {error}
        </div>
      )}

      {/* Templates */}
      {showTemplates && !error && (
        <div style={{ marginBottom: '22px' }}>
          <div
            className="text-[11px] font-bold uppercase tracking-widest"
            style={{ color: 'var(--text-4)', marginBottom: '9px' }}
          >
            Start from a template
          </div>
          <div
            style={{
              display: 'grid',
              gap: '10px',
              gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            }}
          >
            {TEMPLATE_ORDER.map((slug) => {
              const template = AUTOMATION_TEMPLATES[slug]
              return (
                <button
                  key={slug}
                  type="button"
                  onClick={() => startFromTemplate(slug)}
                  className="card-surface"
                  style={{
                    padding: '14px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '7px',
                  }}
                >
                  <span
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '9px',
                      background: 'var(--teal-50)',
                      color: 'var(--teal-600)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MetaIcon name={template.icon} className="w-4 h-4" />
                  </span>
                  <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
                    {template.name}
                  </span>
                  <span className="text-[11.5px]" style={{ color: 'var(--text-3)', lineHeight: 1.5 }}>
                    {template.description}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* List */}
      {automations === null ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--teal-600)' }} />
        </div>
      ) : automations.length === 0 ? (
        !error && (
          <EmptyState
            title="No automations yet"
            description="Pick a template above, or build your own rule from scratch. Automations run on the same WhatsApp number as your inbox, so replies land right in the conversation."
            action={
              <button
                type="button"
                className="btn-primary"
                onClick={() => setView({ mode: 'builder', draft: emptyDraft() })}
              >
                <Plus className="w-4 h-4" />
                New automation
              </button>
            }
          />
        )
      ) : (
        <div style={{ display: 'grid', gap: '9px' }}>
          {automations.map((automation) => {
            const meta = triggerMeta(automation.trigger_type)
            const stat = stats[automation.id]
            return (
              <div
                key={automation.id}
                className="card-surface"
                style={{
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  flexWrap: 'wrap',
                  borderLeft: `3px solid ${automation.is_active ? meta.color : 'var(--border-hi)'}`,
                }}
              >
                <span
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: '10px',
                    background: `${meta.color}14`,
                    color: meta.color,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <MetaIcon name={meta.icon} className="w-4 h-4" />
                </span>

                <div style={{ flex: 1, minWidth: '190px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                      {automation.name}
                    </span>
                    <StatusPill active={automation.is_active} />
                    {stat?.failed ? (
                      <span
                        className="badge"
                        style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c' }}
                      >
                        <AlertTriangle className="w-3 h-3" />
                        {stat.failed} failed this week
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-3)', marginTop: '3px' }}>
                    {meta.label} · ran {automation.execution_count}{' '}
                    {automation.execution_count === 1 ? 'time' : 'times'} · last {relativeTime(automation.last_executed_at)}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                  <RowBtn
                    label="Run a test"
                    onClick={() => testRun(automation)}
                    disabled={busy === automation.id}
                  >
                    {busy === automation.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                  </RowBtn>
                  <RowBtn label="Run log" onClick={() => setView({ mode: 'logs', automation })}>
                    <ScrollText className="w-4 h-4" />
                  </RowBtn>
                  <RowBtn label="Edit" onClick={() => openEditor(automation)}>
                    <Pencil className="w-4 h-4" />
                  </RowBtn>
                  <RowBtn label="Duplicate" onClick={() => duplicate(automation)}>
                    <Copy className="w-4 h-4" />
                  </RowBtn>
                  <RowBtn label="Delete" danger onClick={() => setConfirmDelete(automation)}>
                    <Trash2 className="w-4 h-4" />
                  </RowBtn>
                  <div style={{ marginLeft: '6px' }}>
                    <Toggle
                      checked={automation.is_active}
                      onChange={(next) => toggleActive(automation, next)}
                      label={`Turn ${automation.name} ${automation.is_active ? 'off' : 'on'}`}
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* How it hooks up */}
      {automations && automations.length > 0 && (
        <div
          className="card-surface"
          style={{ padding: '14px 16px', marginTop: '18px', display: 'flex', gap: '11px', maxWidth: '820px' }}
        >
          <Zap className="w-4 h-4" style={{ color: 'var(--teal-600)', flexShrink: 0, marginTop: '2px' }} />
          <div className="text-[12px]" style={{ color: 'var(--text-3)', lineHeight: 1.65 }}>
            Automations run on the WhatsApp number connected in{' '}
            <strong style={{ color: 'var(--text-2)' }}>WhatsApp → Settings</strong>. Messages they send appear in the
            inbox transcript with normal delivery ticks. Steps that <em>wait</em> resume on a schedule — set{' '}
            <code style={{ fontSize: '11px' }}>AUTOMATION_CRON_SECRET</code> and ping{' '}
            <code style={{ fontSize: '11px' }}>/api/automations/cron</code> to guarantee timely resumes.
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {confirmDelete && (
        <div
          onClick={() => setConfirmDelete(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15,23,42,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100,
            padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="card-raised"
            style={{ padding: '20px', maxWidth: '400px', width: '100%' }}
          >
            <div className="text-[15px] font-bold" style={{ color: 'var(--text-1)' }}>
              Delete “{confirmDelete.name}”?
            </div>
            <div className="text-[13px]" style={{ color: 'var(--text-3)', marginTop: '7px', lineHeight: 1.6 }}>
              Its steps and run history go with it. Conversations, tags and leads are untouched.
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '18px' }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(null)}>
                Cancel
              </button>
              <button
                type="button"
                onClick={remove}
                className="btn-primary"
                style={{ background: '#dc2626', boxShadow: 'none' }}
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  )
}

function RowBtn({
  children,
  onClick,
  label,
  danger,
  disabled,
}: {
  children: React.ReactNode
  onClick: () => void
  label: string
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      style={{
        width: 30,
        height: 30,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '8px',
        border: '1px solid transparent',
        background: 'transparent',
        color: danger ? '#dc2626' : 'var(--text-3)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = danger ? '#fef2f2' : 'var(--bg-subtle)'
        e.currentTarget.style.borderColor = 'var(--border)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent'
        e.currentTarget.style.borderColor = 'transparent'
      }}
    >
      {children}
    </button>
  )
}
