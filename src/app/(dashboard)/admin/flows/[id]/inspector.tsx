'use client'

/**
 * Node inspector — the right-hand config panel of the flow builder.
 *
 * Every node type gets a purpose-built form rather than a generic JSON editor,
 * and every "go to" field is a dropdown of real node keys so authors can't
 * create dangling edges by typo. Meta's hard limits (3 buttons, 10 rows, title
 * lengths) are enforced in the UI as well as the validator.
 */

import { AlertCircle, GripVertical, Plus, Trash2, Upload, Loader2 } from 'lucide-react'
import { useState } from 'react'
import type { FlowNodeRow, ValidationIssue } from '@/lib/flows/types'
import { INTERACTIVE_LIMITS } from '@/lib/flows/types'
import { NODE_META, NodeIcon, slugify } from './node-meta'
import { addToast } from '@/lib/toast-store'
import { cn } from '@/lib/utils'

interface InspectorProps {
  node: FlowNodeRow
  nodes: FlowNodeRow[]
  issues: ValidationIssue[]
  isEntry: boolean
  onSetEntry: () => void
  updateNode: (key: string, patch: Partial<FlowNodeRow>) => void
  updateConfig: (key: string, patch: Record<string, unknown>) => void
  removeNode: (key: string) => void
}

export default function Inspector({
  node,
  nodes,
  issues,
  isEntry,
  onSetEntry,
  updateNode,
  updateConfig,
  removeNode,
}: InspectorProps) {
  const cfg = (node.config || {}) as any
  const targets = nodes.filter((n) => n.node_key !== node.node_key)
  const meta = NODE_META[node.node_type]
  const nodeIssues = issues.filter((issue) => issue.node_key === node.node_key)

  const set = (patch: Record<string, unknown>) => updateConfig(node.node_key, patch)
  const errorFor = (field: string) => nodeIssues.find((i) => i.field === field && i.severity === 'error')?.message

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <NodeIcon type={node.node_type} size={40} />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{meta.label}</h3>
          <p className="text-xs text-muted-foreground">{meta.blurb}</p>
        </div>
      </div>

      {nodeIssues.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-1">
          {nodeIssues.map((issue, i) => (
            <p
              key={i}
              className={cn(
                'text-xs flex items-start gap-1.5',
                issue.severity === 'error' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'
              )}
            >
              <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
              {issue.message}
            </p>
          ))}
        </div>
      )}

      <Field label="Node key" hint="Used to reference this step from other nodes.">
        <input
          className="input-field"
          value={node.node_key}
          onChange={(e) => updateNode(node.node_key, { node_key: slugify(e.target.value) })}
        />
      </Field>

      <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
        <input type="checkbox" checked={isEntry} onChange={onSetEntry} className="rounded border-input" />
        <span className={cn(isEntry && 'font-medium')}>Start the flow at this node</span>
      </label>

      <div className="h-px bg-border" />

      {/* ------------------------------------------------- per-type forms */}
      {node.node_type === 'send_message' && (
        <>
          <TextArea label="Message" value={cfg.text} error={errorFor('text')} onChange={(v) => set({ text: v })} />
          <NextSelect label="Then go to" value={cfg.next_node_key} error={errorFor('next_node_key')} targets={targets} onChange={(v) => set({ next_node_key: v })} />
        </>
      )}

      {node.node_type === 'send_buttons' && (
        <ButtonsForm cfg={cfg} targets={targets} set={set} errorFor={errorFor} />
      )}

      {node.node_type === 'send_list' && <ListForm cfg={cfg} targets={targets} set={set} errorFor={errorFor} />}

      {node.node_type === 'send_media' && <MediaForm cfg={cfg} targets={targets} set={set} errorFor={errorFor} />}

      {node.node_type === 'collect_input' && (
        <>
          <TextArea label="Question" value={cfg.prompt} error={errorFor('prompt')} onChange={(v) => set({ prompt: v })} />
          <Field label="Save answer as" hint="Reference it later with {{vars.name}}." error={errorFor('variable_name')}>
            <input
              className="input-field"
              value={cfg.variable_name || ''}
              placeholder="budget"
              onChange={(e) => set({ variable_name: e.target.value.replace(/[^\w]/g, '_') })}
            />
          </Field>
          <Field label="Expected answer">
            <select className="input-field" value={cfg.validation || 'any'} onChange={(e) => set({ validation: e.target.value })}>
              <option value="any">Any text</option>
              <option value="email">Email address</option>
              <option value="phone">Phone number</option>
              <option value="number">Number</option>
            </select>
          </Field>
          <NextSelect label="Then go to" value={cfg.next_node_key} error={errorFor('next_node_key')} targets={targets} onChange={(v) => set({ next_node_key: v })} />
        </>
      )}

      {node.node_type === 'condition' && (
        <>
          <Field label="Check">
            <select className="input-field" value={cfg.subject || 'variable'} onChange={(e) => set({ subject: e.target.value })}>
              <option value="variable">A collected variable</option>
              <option value="tag">A contact tag</option>
              <option value="contact_field">A contact field</option>
            </select>
          </Field>
          <Field
            label={cfg.subject === 'tag' ? 'Tag name' : cfg.subject === 'contact_field' ? 'Field (name, email, company)' : 'Variable name'}
            error={errorFor('variable_name')}
          >
            <input className="input-field" value={cfg.variable_name || ''} onChange={(e) => set({ variable_name: e.target.value })} />
          </Field>
          <Field label="Operator">
            <select className="input-field" value={cfg.operator || 'contains'} onChange={(e) => set({ operator: e.target.value })}>
              <option value="equals">Equals</option>
              <option value="contains">Contains</option>
              <option value="present">Is present</option>
              <option value="absent">Is absent</option>
              <option value="gt">Greater than</option>
              <option value="lt">Less than</option>
            </select>
          </Field>
          {['equals', 'contains', 'gt', 'lt'].includes(cfg.operator || 'contains') && (
            <Field label="Value" error={errorFor('value')}>
              <input className="input-field" value={cfg.value || ''} onChange={(e) => set({ value: e.target.value })} />
            </Field>
          )}
          <NextSelect label="If true, go to" value={cfg.true_node_key} error={errorFor('true_node_key')} targets={targets} onChange={(v) => set({ true_node_key: v })} />
          <NextSelect label="If false, go to" value={cfg.false_node_key} error={errorFor('false_node_key')} targets={targets} onChange={(v) => set({ false_node_key: v })} />
        </>
      )}

      {node.node_type === 'set_tag' && (
        <>
          <Field label="Action">
            <select className="input-field" value={cfg.action || 'add'} onChange={(e) => set({ action: e.target.value })}>
              <option value="add">Add tag</option>
              <option value="remove">Remove tag</option>
            </select>
          </Field>
          <Field label="Tag" error={errorFor('tag')}>
            <input className="input-field" value={cfg.tag || ''} placeholder="qualified" onChange={(e) => set({ tag: e.target.value })} />
          </Field>
          <NextSelect label="Then go to" value={cfg.next_node_key} error={errorFor('next_node_key')} targets={targets} onChange={(v) => set({ next_node_key: v })} />
        </>
      )}

      {node.node_type === 'delay' && (
        <>
          <Field label="Wait for (minutes)" hint="The flow resumes automatically once the timer elapses." error={errorFor('minutes')}>
            <input
              className="input-field"
              type="number"
              min={1}
              value={cfg.minutes ?? 60}
              onChange={(e) => set({ minutes: Number(e.target.value) })}
            />
          </Field>
          <NextSelect label="Then go to" value={cfg.next_node_key} error={errorFor('next_node_key')} targets={targets} onChange={(v) => set({ next_node_key: v })} />
        </>
      )}

      {node.node_type === 'handoff' && (
        <>
          <TextArea label="Message to customer" value={cfg.message} onChange={(v) => set({ message: v })} />
          <Field label="Internal note" hint="Recorded on the run timeline; the customer never sees it.">
            <input className="input-field" value={cfg.note || ''} onChange={(e) => set({ note: e.target.value })} />
          </Field>
          <p className="text-xs text-muted-foreground rounded-lg bg-muted/50 p-3">
            Handoff pauses the AI bot for this conversation and marks it pending so an agent picks it up.
          </p>
        </>
      )}

      {node.node_type === 'end' && (
        <TextArea label="Closing message" value={cfg.message} onChange={(v) => set({ message: v })} />
      )}

      <div className="h-px bg-border" />

      <button
        onClick={() => removeNode(node.node_key)}
        className="w-full flex items-center justify-center gap-2 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
      >
        <Trash2 className="w-4 h-4" /> Delete node
      </button>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Sub-forms                                                           */
/* ------------------------------------------------------------------ */

function ButtonsForm({ cfg, targets, set, errorFor }: SubFormProps) {
  const buttons: any[] = Array.isArray(cfg.buttons) ? cfg.buttons : []
  const atLimit = buttons.length >= INTERACTIVE_LIMITS.buttons.maxButtons

  const update = (index: number, patch: Record<string, unknown>) => {
    const next = [...buttons]
    next[index] = { ...next[index], ...patch }
    set({ buttons: next })
  }

  return (
    <>
      <TextArea label="Message" value={cfg.text} error={errorFor('text')} onChange={(v) => set({ text: v })} />

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium">Buttons</label>
          <span className="text-[10px] text-muted-foreground">
            {buttons.length}/{INTERACTIVE_LIMITS.buttons.maxButtons}
          </span>
        </div>

        {buttons.map((button, i) => (
          <div key={i} className="rounded-lg border p-3 space-y-2 bg-muted/20">
            <div className="flex items-center gap-2">
              <GripVertical className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <input
                className="input-field h-8 text-xs"
                value={button.title || ''}
                maxLength={INTERACTIVE_LIMITS.buttons.titleMax}
                placeholder="Button label"
                onChange={(e) =>
                  update(i, {
                    title: e.target.value,
                    // Keep the reply id in sync until the author edits it away.
                    reply_id: slugify(e.target.value || `button_${i + 1}`),
                  })
                }
              />
              <button
                onClick={() => set({ buttons: buttons.filter((_, index) => index !== i) })}
                className="p-1.5 text-destructive hover:bg-destructive/10 rounded shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <select
              className="input-field h-8 text-xs"
              value={button.next_node_key || ''}
              onChange={(e) => update(i, { next_node_key: e.target.value })}
            >
              <option value="">Go to…</option>
              {targets.map((t) => (
                <option key={t.node_key} value={t.node_key}>
                  {t.node_key}
                </option>
              ))}
            </select>
          </div>
        ))}

        <button
          disabled={atLimit}
          onClick={() =>
            set({
              buttons: [...buttons, { reply_id: `button_${buttons.length + 1}`, title: `Option ${buttons.length + 1}`, next_node_key: '' }],
            })
          }
          className="btn-secondary w-full h-9 text-xs disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          {atLimit ? 'WhatsApp allows 3 buttons max' : 'Add button'}
        </button>
      </div>
    </>
  )
}

function ListForm({ cfg, targets, set, errorFor }: SubFormProps) {
  const sections: any[] = Array.isArray(cfg.sections) && cfg.sections.length ? cfg.sections : [{ title: 'Options', rows: [] }]
  const section = sections[0]
  const rows: any[] = Array.isArray(section.rows) ? section.rows : []
  const atLimit = rows.length >= INTERACTIVE_LIMITS.list.maxRows

  const writeRows = (next: any[]) => set({ sections: [{ ...section, rows: next }] })
  const update = (index: number, patch: Record<string, unknown>) => {
    const next = [...rows]
    next[index] = { ...next[index], ...patch }
    writeRows(next)
  }

  return (
    <>
      <TextArea label="Message" value={cfg.text} error={errorFor('text')} onChange={(v) => set({ text: v })} />
      <Field label="List button label" error={errorFor('button_label')}>
        <input
          className="input-field"
          value={cfg.button_label || ''}
          maxLength={INTERACTIVE_LIMITS.list.buttonLabelMax}
          placeholder="View options"
          onChange={(e) => set({ button_label: e.target.value })}
        />
      </Field>
      <Field label="Section title">
        <input className="input-field" value={section.title || ''} onChange={(e) => set({ sections: [{ ...section, title: e.target.value }] })} />
      </Field>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium">Rows</label>
          <span className="text-[10px] text-muted-foreground">
            {rows.length}/{INTERACTIVE_LIMITS.list.maxRows}
          </span>
        </div>

        {rows.map((row, i) => (
          <div key={i} className="rounded-lg border p-3 space-y-2 bg-muted/20">
            <div className="flex items-center gap-2">
              <input
                className="input-field h-8 text-xs"
                value={row.title || ''}
                maxLength={INTERACTIVE_LIMITS.list.rowTitleMax}
                placeholder="Row title"
                onChange={(e) => update(i, { title: e.target.value, reply_id: slugify(e.target.value || `row_${i + 1}`) })}
              />
              <button
                onClick={() => writeRows(rows.filter((_, index) => index !== i))}
                className="p-1.5 text-destructive hover:bg-destructive/10 rounded shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              className="input-field h-8 text-xs"
              value={row.description || ''}
              maxLength={72}
              placeholder="Description (optional)"
              onChange={(e) => update(i, { description: e.target.value })}
            />
            <select className="input-field h-8 text-xs" value={row.next_node_key || ''} onChange={(e) => update(i, { next_node_key: e.target.value })}>
              <option value="">Go to…</option>
              {targets.map((t) => (
                <option key={t.node_key} value={t.node_key}>
                  {t.node_key}
                </option>
              ))}
            </select>
          </div>
        ))}

        <button
          disabled={atLimit}
          onClick={() => writeRows([...rows, { reply_id: `row_${rows.length + 1}`, title: `Option ${rows.length + 1}`, description: '', next_node_key: '' }])}
          className="btn-secondary w-full h-9 text-xs disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          {atLimit ? 'WhatsApp allows 10 rows max' : 'Add row'}
        </button>
      </div>
    </>
  )
}

function MediaForm({ cfg, targets, set, errorFor }: SubFormProps) {
  const [uploading, setUploading] = useState(false)

  /** Reuse the WhatsApp media endpoint so Meta can fetch the public URL. */
  async function upload(file: File) {
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/whatsapp/media', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Upload failed')
      set({ media_url: data.url, media_type: data.kind, filename: data.filename })
      addToast({ title: 'Media uploaded', type: 'success', variant: 'compact' })
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Upload failed', type: 'error', variant: 'compact' })
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      <Field label="Media type">
        <select className="input-field" value={cfg.media_type || 'image'} onChange={(e) => set({ media_type: e.target.value })}>
          <option value="image">Image</option>
          <option value="video">Video</option>
          <option value="document">Document</option>
        </select>
      </Field>

      <Field label="Media URL" hint="Must be publicly reachable — Meta fetches it when sending." error={errorFor('media_url')}>
        <input className="input-field" value={cfg.media_url || ''} placeholder="https://…" onChange={(e) => set({ media_url: e.target.value })} />
      </Field>

      <label className="btn-secondary w-full h-9 text-xs cursor-pointer">
        {uploading ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 mr-1.5" />}
        {uploading ? 'Uploading…' : 'Upload a file instead'}
        <input
          type="file"
          className="hidden"
          disabled={uploading}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) upload(file)
          }}
        />
      </label>

      {cfg.media_url && cfg.media_type === 'image' && (
        <img src={cfg.media_url} alt="" className="w-full rounded-lg border max-h-40 object-cover" />
      )}

      <TextArea label="Caption" value={cfg.caption} onChange={(v) => set({ caption: v })} />
      <NextSelect label="Then go to" value={cfg.next_node_key} error={errorFor('next_node_key')} targets={targets} onChange={(v) => set({ next_node_key: v })} />
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

interface SubFormProps {
  cfg: any
  targets: FlowNodeRow[]
  set: (patch: Record<string, unknown>) => void
  errorFor: (field: string) => string | undefined
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium">{label}</label>
      {children}
      {error ? (
        <p className="text-[11px] text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

function TextArea({
  label,
  value,
  error,
  onChange,
}: {
  label: string
  value?: string
  error?: string
  onChange: (value: string) => void
}) {
  return (
    <Field label={label} error={error} hint="Supports {{vars.name}} and {{contact.name}}.">
      <textarea className="input-field h-auto resize-none" rows={3} value={value || ''} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

function NextSelect({
  label,
  value,
  error,
  targets,
  onChange,
}: {
  label: string
  value?: string
  error?: string
  targets: FlowNodeRow[]
  onChange: (value: string) => void
}) {
  return (
    <Field label={label} error={error}>
      <select className="input-field" value={value || ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a node…</option>
        {targets.map((target) => (
          <option key={target.node_key} value={target.node_key}>
            {target.node_key} · {NODE_META[target.node_type].label}
          </option>
        ))}
      </select>
    </Field>
  )
}
