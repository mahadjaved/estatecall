'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  Loader2,
  Plus,
  Save,
  Trash2,
  Zap,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { STEP_ORDER, TRIGGER_ORDER, blankStepConfig, stepMeta, triggerMeta } from '@/lib/automations/meta'
import type { AutomationStepType, AutomationTriggerType } from '@/lib/automations/types'
import StepEditor from './step-editor'
import { FieldLabel, MetaIcon, Toggle } from './ui'
import type { CustomFieldRef, DraftAutomation, DraftStep, TagRef } from './types'

function cid() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `c_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}

export function emptyDraft(): DraftAutomation {
  return {
    name: '',
    description: '',
    trigger_type: 'new_message_received',
    trigger_config: {},
    is_active: false,
    stop_ai_reply: true,
    steps: [],
  }
}

export function makeStep(type: AutomationStepType): DraftStep {
  return {
    cid: cid(),
    step_type: type,
    step_config: blankStepConfig(type),
    branches: { yes: [], no: [] },
  }
}

/** API tree → draft tree (adds client ids). */
export function toDraftSteps(nodes: Array<{
  step_type: string
  step_config: Record<string, unknown>
  branches?: { yes?: unknown[]; no?: unknown[] }
}>): DraftStep[] {
  return nodes.map((n) => ({
    cid: cid(),
    step_type: n.step_type,
    step_config: n.step_config ?? {},
    branches: {
      yes: toDraftSteps((n.branches?.yes ?? []) as never[]),
      no: toDraftSteps((n.branches?.no ?? []) as never[]),
    },
  }))
}

/** Draft tree → API payload (drops client ids). */
function toPayload(steps: DraftStep[]): Array<Record<string, unknown>> {
  return steps.map((s) => ({
    step_type: s.step_type,
    step_config: s.step_config,
    ...(s.step_type === 'condition'
      ? { branches: { yes: toPayload(s.branches.yes), no: toPayload(s.branches.no) } }
      : {}),
  }))
}

/* ------------------------------------------------------------------ */
/* Tree operations — immutable, applied at any nesting depth           */
/* ------------------------------------------------------------------ */

type Updater = (steps: DraftStep[]) => DraftStep[]

function mapTree(steps: DraftStep[], fn: Updater): DraftStep[] {
  return fn(steps).map((s) =>
    s.step_type === 'condition'
      ? { ...s, branches: { yes: mapTree(s.branches.yes, fn), no: mapTree(s.branches.no, fn) } }
      : s
  )
}

function updateConfig(steps: DraftStep[], target: string, config: Record<string, unknown>): DraftStep[] {
  return mapTree(steps, (list) => list.map((s) => (s.cid === target ? { ...s, step_config: config } : s)))
}

function removeStep(steps: DraftStep[], target: string): DraftStep[] {
  return mapTree(steps, (list) => list.filter((s) => s.cid !== target))
}

function moveStep(steps: DraftStep[], target: string, delta: number): DraftStep[] {
  return mapTree(steps, (list) => {
    const index = list.findIndex((s) => s.cid === target)
    if (index === -1) return list
    const next = index + delta
    if (next < 0 || next >= list.length) return list
    const copy = [...list]
    ;[copy[index], copy[next]] = [copy[next], copy[index]]
    return copy
  })
}

function addToBranch(
  steps: DraftStep[],
  parentCid: string,
  branch: 'yes' | 'no',
  step: DraftStep
): DraftStep[] {
  return steps.map((s) => {
    if (s.cid === parentCid) {
      return { ...s, branches: { ...s.branches, [branch]: [...s.branches[branch], step] } }
    }
    if (s.step_type === 'condition') {
      return {
        ...s,
        branches: {
          yes: addToBranch(s.branches.yes, parentCid, branch, step),
          no: addToBranch(s.branches.no, parentCid, branch, step),
        },
      }
    }
    return s
  })
}

/* ------------------------------------------------------------------ */
/* Add-step menu                                                       */
/* ------------------------------------------------------------------ */

function AddStepButton({
  label,
  onAdd,
  compact,
}: {
  label: string
  onAdd: (type: AutomationStepType) => void
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    // Defer so the click that opened the menu doesn't immediately close it.
    const t = setTimeout(() => document.addEventListener('click', close), 0)
    return () => {
      clearTimeout(t)
      document.removeEventListener('click', close)
    }
  }, [open])

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        className={compact ? 'btn-secondary' : 'btn-secondary'}
        style={compact ? { padding: '5px 10px', fontSize: '12px' } : undefined}
      >
        <Plus className="w-3.5 h-3.5" />
        {label}
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="card-raised"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            zIndex: 40,
            width: '290px',
            maxHeight: '340px',
            overflowY: 'auto',
            padding: '6px',
          }}
        >
          {STEP_ORDER.map((type) => {
            const meta = stepMeta(type)
            return (
              <button
                key={type}
                type="button"
                onClick={() => {
                  onAdd(type)
                  setOpen(false)
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  gap: '10px',
                  alignItems: 'flex-start',
                  padding: '8px 9px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-subtle)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                <span style={{ color: meta.color, marginTop: '1px' }}>
                  <MetaIcon name={meta.icon} className="w-4 h-4" />
                </span>
                <span>
                  <span className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)', display: 'block' }}>
                    {meta.label}
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--text-3)', lineHeight: 1.45 }}>
                    {meta.description}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Step card                                                           */
/* ------------------------------------------------------------------ */

function StepCard({
  step,
  index,
  total,
  depth,
  tags,
  customFields,
  onChange,
  onRemove,
  onMove,
  onAddToBranch,
}: {
  step: DraftStep
  index: number
  total: number
  depth: number
  tags: TagRef[]
  customFields: CustomFieldRef[]
  onChange: (cid: string, config: Record<string, unknown>) => void
  onRemove: (cid: string) => void
  onMove: (cid: string, delta: number) => void
  onAddToBranch: (parentCid: string, branch: 'yes' | 'no', type: AutomationStepType) => void
}) {
  const meta = stepMeta(step.step_type)
  const [open, setOpen] = useState(true)

  return (
    <div
      className="card-surface"
      style={{ borderLeft: `3px solid ${meta.color}`, overflow: 'visible' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '11px 13px' }}>
        <span
          style={{
            width: 26,
            height: 26,
            borderRadius: '7px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: `${meta.color}14`,
            color: meta.color,
            flexShrink: 0,
          }}
        >
          <MetaIcon name={meta.icon} className="w-3.5 h-3.5" />
        </span>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          style={{
            flex: 1,
            textAlign: 'left',
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            padding: 0,
            minWidth: 0,
          }}
        >
          <div className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
            {index + 1}. {meta.label}
          </div>
          <div
            className="text-[11.5px]"
            style={{
              color: 'var(--text-3)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {summarise(step, tags)}
          </div>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
          <IconBtn label="Move up" disabled={index === 0} onClick={() => onMove(step.cid, -1)}>
            <ArrowUp className="w-3.5 h-3.5" />
          </IconBtn>
          <IconBtn label="Move down" disabled={index === total - 1} onClick={() => onMove(step.cid, 1)}>
            <ArrowDown className="w-3.5 h-3.5" />
          </IconBtn>
          <IconBtn label="Remove step" danger onClick={() => onRemove(step.cid)}>
            <Trash2 className="w-3.5 h-3.5" />
          </IconBtn>
          <IconBtn label={open ? 'Collapse' : 'Expand'} onClick={() => setOpen((v) => !v)}>
            <ChevronDown
              className="w-3.5 h-3.5"
              style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}
            />
          </IconBtn>
        </div>
      </div>

      {open && (
        <div style={{ padding: '0 13px 13px', borderTop: '1px solid var(--border)', paddingTop: '13px' }}>
          <StepEditor
            step={step}
            tags={tags}
            customFields={customFields}
            onChange={(config) => onChange(step.cid, config)}
          />

          {step.step_type === 'condition' && depth < 2 && (
            <div style={{ display: 'grid', gap: '10px', marginTop: '14px' }}>
              {(['yes', 'no'] as const).map((branch) => (
                <div
                  key={branch}
                  style={{
                    borderLeft: `2px solid ${branch === 'yes' ? '#10b981' : '#f43f5e'}`,
                    paddingLeft: '11px',
                  }}
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: branch === 'yes' ? '#059669' : '#e11d48', marginBottom: '7px' }}
                  >
                    {branch === 'yes' ? 'If true' : 'Otherwise'}
                  </div>

                  <div style={{ display: 'grid', gap: '7px' }}>
                    {step.branches[branch].map((child, i) => (
                      <StepCard
                        key={child.cid}
                        step={child}
                        index={i}
                        total={step.branches[branch].length}
                        depth={depth + 1}
                        tags={tags}
                        customFields={customFields}
                        onChange={onChange}
                        onRemove={onRemove}
                        onMove={onMove}
                        onAddToBranch={onAddToBranch}
                      />
                    ))}
                    <div>
                      <AddStepButton
                        compact
                        label="Add step"
                        onAdd={(type) => onAddToBranch(step.cid, branch, type)}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {step.step_type === 'condition' && depth >= 2 && (
            <div className="text-[11.5px]" style={{ color: 'var(--text-4)', marginTop: '10px' }}>
              Nesting is limited to two levels to keep runs predictable.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function IconBtn({
  children,
  onClick,
  disabled,
  danger,
  label,
}: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
  danger?: boolean
  label: string
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 26,
        height: 26,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '6px',
        border: 'none',
        background: 'transparent',
        color: disabled ? 'var(--text-4)' : danger ? '#dc2626' : 'var(--text-3)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
      }}
    >
      {children}
    </button>
  )
}

function summarise(step: DraftStep, tags: TagRef[]): string {
  const c = step.step_config
  switch (step.step_type) {
    case 'send_message':
      return String(c.text || 'No message yet')
    case 'send_template':
      return String(c.template_name || 'No template chosen')
    case 'add_tag':
    case 'remove_tag':
      return tags.find((t) => t.id === c.tag_id)?.name || 'No tag chosen'
    case 'wait':
      return `${c.amount ?? '?'} ${c.unit ?? ''}`
    case 'condition':
      return `Check: ${String(c.subject || '').replace(/_/g, ' ')}`
    case 'send_webhook':
      return String(c.url || 'No URL yet')
    case 'update_lead_status':
      return `Mark lead ${c.status}`
    case 'set_conversation_status':
      return `Mark conversation ${c.status}`
    case 'notify_team':
      return String(c.title || 'No title yet')
    default:
      return stepMeta(step.step_type).description
  }
}

/* ------------------------------------------------------------------ */
/* Builder                                                             */
/* ------------------------------------------------------------------ */

export default function AutomationBuilder({
  initial,
  tags,
  customFields,
  onBack,
  onSaved,
}: {
  initial: DraftAutomation
  tags: TagRef[]
  customFields: CustomFieldRef[]
  onBack: () => void
  onSaved: (id: string) => void
}) {
  const [draft, setDraft] = useState<DraftAutomation>(initial)
  const [saving, setSaving] = useState(false)
  const [issues, setIssues] = useState<Array<{ path: string; message: string }>>([])

  useEffect(() => setDraft(initial), [initial])

  const meta = triggerMeta(draft.trigger_type)

  const setSteps = useCallback((fn: (steps: DraftStep[]) => DraftStep[]) => {
    setDraft((d) => ({ ...d, steps: fn(d.steps) }))
  }, [])

  const handleChange = useCallback(
    (target: string, config: Record<string, unknown>) => setSteps((s) => updateConfig(s, target, config)),
    [setSteps]
  )
  const handleRemove = useCallback((target: string) => setSteps((s) => removeStep(s, target)), [setSteps])
  const handleMove = useCallback(
    (target: string, delta: number) => setSteps((s) => moveStep(s, target, delta)),
    [setSteps]
  )
  const handleAddToBranch = useCallback(
    (parent: string, branch: 'yes' | 'no', type: AutomationStepType) =>
      setSteps((s) => addToBranch(s, parent, branch, makeStep(type))),
    [setSteps]
  )

  const keywords = useMemo(() => {
    const k = (draft.trigger_config as { keywords?: string[] }).keywords
    return Array.isArray(k) ? k.join(', ') : ''
  }, [draft.trigger_config])

  const save = async (activate?: boolean) => {
    setSaving(true)
    setIssues([])

    const isActive = activate ?? draft.is_active
    const payload = {
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      trigger_type: draft.trigger_type,
      trigger_config: draft.trigger_config,
      is_active: isActive,
      stop_ai_reply: draft.stop_ai_reply,
      steps: toPayload(draft.steps),
    }

    if (!payload.name) {
      addToast({ title: 'Give the automation a name', type: 'error', variant: 'compact' })
      setSaving(false)
      return
    }

    try {
      const res = draft.id
        ? await fetch(`/api/automations/${draft.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/automations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })

      const data = await res.json()
      if (!res.ok) {
        if (Array.isArray(data.issues)) setIssues(data.issues)
        addToast({ title: data.error || 'Could not save', type: 'error', variant: 'compact' })
        setSaving(false)
        return
      }

      addToast({
        title: isActive ? 'Automation is live' : 'Draft saved',
        description: isActive ? 'It will run the next time the trigger fires.' : undefined,
        type: 'success',
        variant: 'compact',
      })
      onSaved(data.automation?.id || draft.id || '')
    } catch {
      addToast({ title: 'Network error', type: 'error', variant: 'compact' })
    }
    setSaving(false)
  }

  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <button type="button" onClick={onBack} className="btn-secondary" style={{ padding: '7px 11px' }}>
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <div style={{ flex: 1, minWidth: '180px' }}>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>
            {draft.id ? 'Edit automation' : 'New automation'}
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Pick what starts it, then chain the actions that follow.
          </p>
        </div>
        <button type="button" onClick={() => save(false)} disabled={saving} className="btn-secondary">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save draft
        </button>
        <button type="button" onClick={() => save(true)} disabled={saving} className="btn-primary">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
          Save &amp; turn on
        </button>
      </div>

      {issues.length > 0 && (
        <div
          style={{
            padding: '13px 15px',
            borderRadius: '12px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            marginBottom: '16px',
          }}
        >
          <div className="text-[13px] font-bold" style={{ color: '#b91c1c', marginBottom: '6px' }}>
            Fix these before turning it on
          </div>
          <ul style={{ margin: 0, paddingLeft: '18px' }}>
            {issues.map((issue, i) => (
              <li key={i} className="text-[12.5px]" style={{ color: '#991b1b', lineHeight: 1.7 }}>
                {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div style={{ display: 'grid', gap: '16px', maxWidth: '820px' }}>
        {/* Basics */}
        <div className="card-surface" style={{ padding: '18px' }}>
          <div style={{ display: 'grid', gap: '14px' }}>
            <div>
              <FieldLabel>Name</FieldLabel>
              <input
                className="input-field"
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder="Instant welcome for new enquiries"
              />
            </div>
            <div>
              <FieldLabel hint="Optional. A note to your future self about what this rule is for.">
                Description
              </FieldLabel>
              <input
                className="input-field"
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              />
            </div>
          </div>
        </div>

        {/* Trigger */}
        <div className="card-surface" style={{ padding: '18px', borderLeft: `3px solid ${meta.color}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '13px' }}>
            <span style={{ color: meta.color }}>
              <MetaIcon name={meta.icon} className="w-4 h-4" />
            </span>
            <div className="text-[13px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-2)' }}>
              When this happens
            </div>
          </div>

          <div style={{ display: 'grid', gap: '13px' }}>
            <div>
              <select
                value={draft.trigger_type}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, trigger_type: e.target.value, trigger_config: {} }))
                }
                style={{
                  width: '100%',
                  padding: '9px 11px',
                  fontSize: '13px',
                  borderRadius: '8px',
                  border: '1px solid var(--border)',
                  background: '#fff',
                  color: 'var(--text-1)',
                }}
              >
                {TRIGGER_ORDER.map((t) => (
                  <option key={t} value={t}>
                    {triggerMeta(t).label}
                  </option>
                ))}
              </select>
              <div className="text-[11.5px]" style={{ color: 'var(--text-3)', marginTop: '6px', lineHeight: 1.55 }}>
                {meta.description}
              </div>
            </div>

            {draft.trigger_type === 'keyword_match' && (
              <>
                <div>
                  <FieldLabel hint="Comma separated. The rule fires if any one of them matches.">Keywords</FieldLabel>
                  <input
                    className="input-field"
                    value={keywords}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        trigger_config: {
                          ...d.trigger_config,
                          keywords: e.target.value
                            .split(',')
                            .map((k) => k.trim())
                            .filter(Boolean),
                        },
                      }))
                    }
                    placeholder="viewing, price, mortgage"
                  />
                </div>
                <div style={{ display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <label
                    className="text-[12.5px]"
                    style={{ display: 'flex', alignItems: 'center', gap: '7px', color: 'var(--text-2)' }}
                  >
                    Match
                    <select
                      value={String((draft.trigger_config as { match_type?: string }).match_type ?? 'contains')}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          trigger_config: { ...d.trigger_config, match_type: e.target.value },
                        }))
                      }
                      style={{
                        padding: '5px 8px',
                        fontSize: '12.5px',
                        borderRadius: '7px',
                        border: '1px solid var(--border)',
                        background: '#fff',
                      }}
                    >
                      <option value="contains">anywhere in the message</option>
                      <option value="exact">the whole message exactly</option>
                    </select>
                  </label>
                  <label
                    className="text-[12.5px]"
                    style={{ display: 'flex', alignItems: 'center', gap: '7px', color: 'var(--text-2)' }}
                  >
                    <Toggle
                      size="sm"
                      checked={Boolean((draft.trigger_config as { case_sensitive?: boolean }).case_sensitive)}
                      onChange={(v) =>
                        setDraft((d) => ({
                          ...d,
                          trigger_config: { ...d.trigger_config, case_sensitive: v },
                        }))
                      }
                      label="Case sensitive"
                    />
                    Case sensitive
                  </label>
                </div>
              </>
            )}

            {draft.trigger_type === 'tag_added' && (
              <div>
                <FieldLabel hint="Fires when this tag is attached from the inbox or by another automation.">
                  Tag
                </FieldLabel>
                <select
                  value={String((draft.trigger_config as { tag_id?: string }).tag_id ?? '')}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, trigger_config: { ...d.trigger_config, tag_id: e.target.value } }))
                  }
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    fontSize: '13px',
                    borderRadius: '8px',
                    border: '1px solid var(--border)',
                    background: '#fff',
                  }}
                >
                  <option value="">Select a tag…</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Steps */}
        <div>
          <div
            className="text-[13px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--text-2)', marginBottom: '10px' }}
          >
            Then do this
          </div>

          <div style={{ display: 'grid', gap: '9px' }}>
            {draft.steps.map((step, i) => (
              <StepCard
                key={step.cid}
                step={step}
                index={i}
                total={draft.steps.length}
                depth={0}
                tags={tags}
                customFields={customFields}
                onChange={handleChange}
                onRemove={handleRemove}
                onMove={handleMove}
                onAddToBranch={handleAddToBranch}
              />
            ))}

            {draft.steps.length === 0 && (
              <div
                className="text-[12.5px]"
                style={{
                  padding: '22px',
                  borderRadius: '12px',
                  border: '1px dashed var(--border-hi)',
                  color: 'var(--text-3)',
                  textAlign: 'center',
                }}
              >
                No steps yet. Add the first action this automation should take.
              </div>
            )}

            <div>
              <AddStepButton
                label="Add step"
                onAdd={(type) => setDraft((d) => ({ ...d, steps: [...d.steps, makeStep(type)] }))}
              />
            </div>
          </div>
        </div>

        {/* Behaviour */}
        <div className="card-surface" style={{ padding: '16px 18px' }}>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
            <Toggle
              checked={draft.stop_ai_reply}
              onChange={(v) => setDraft((d) => ({ ...d, stop_ai_reply: v }))}
              label="Hold the AI assistant back"
            />
            <div>
              <div className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
                Hold the AI assistant back when this replies
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-3)', marginTop: '3px', lineHeight: 1.55 }}>
                Recommended. If a step in this automation sends a WhatsApp message, the AI assistant skips its own
                reply for that inbound — so the customer never gets two answers to one question.
              </div>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
