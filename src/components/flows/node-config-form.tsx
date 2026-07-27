'use client'

/**
 * Per-node configuration form.
 *
 * Ported from wacrm's `src/components/flows/forms/node-config-form.tsx`,
 * extended with forms for the node types this port adds (wait, webhook,
 * send_template, create_ticket).
 *
 * One component with a switch on `node_type` rather than fourteen
 * separate components: every branch shares the same field primitives,
 * the same issue lookup, and the same "next node" picker, so splitting
 * them would mostly duplicate plumbing. It is rendered in both views —
 * inside the list card and inside the canvas side panel — so the two
 * can never drift.
 */

import { useMemo } from 'react'
import { Plus, Trash2 } from 'lucide-react'

import { useFlowEditor } from './flow-editor-state'
import {
  Field,
  NodeKeySelect,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
  issueAt,
} from './fields'
import type { BuilderNode } from '@/lib/flows/edges'

interface TagOption {
  id: string
  name: string
}

export function NodeConfigForm({ node, tags }: { node: BuilderNode; tags: TagOption[] }) {
  const { state, issues, updateNodeConfig, canEdit } = useFlowEditor()

  const cfg = node.config ?? {}
  const set = (patch: Record<string, unknown>) => updateNodeConfig(node.node_key, patch)
  const err = (path: string) => issueAt(issues, node.node_key, path)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')

  const nodeOptions = useMemo(
    () => state.nodes.map((n) => ({ node_key: n.node_key, node_type: n.node_type })),
    [state.nodes]
  )

  const nextPicker = (
    <NodeKeySelect
      label="Next node"
      value={str(cfg.next_node_key)}
      onChange={(v) => set({ next_node_key: v })}
      nodes={nodeOptions}
      excludeKey={node.node_key}
      error={err('next_node_key')}
      disabled={!canEdit}
    />
  )

  switch (node.node_type) {
    case 'start':
      return (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            The flow begins here and immediately moves to the node below.
          </p>
          {nextPicker}
        </div>
      )

    case 'send_message':
      return (
        <div className="space-y-3">
          <TextAreaField
            label="Message text"
            value={str(cfg.text)}
            onChange={(v) => set({ text: v })}
            placeholder="Hi {{vars.name}}, how can we help?"
            hint="Use {{vars.key}} to insert something you collected earlier."
            error={err('text')}
            disabled={!canEdit}
            rows={4}
          />
          {nextPicker}
        </div>
      )

    case 'send_buttons': {
      const buttons = Array.isArray(cfg.buttons) ? (cfg.buttons as any[]) : []
      const patchButton = (i: number, patch: Record<string, unknown>) =>
        set({ buttons: buttons.map((b, bi) => (bi === i ? { ...b, ...patch } : b)) })

      return (
        <div className="space-y-3">
          <TextAreaField
            label="Body text"
            value={str(cfg.text)}
            onChange={(v) => set({ text: v })}
            error={err('text')}
            disabled={!canEdit}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Header (optional)"
              value={str(cfg.header_text)}
              onChange={(v) => set({ header_text: v })}
              maxLength={60}
              disabled={!canEdit}
            />
            <TextField
              label="Footer (optional)"
              value={str(cfg.footer_text)}
              onChange={(v) => set({ footer_text: v })}
              maxLength={60}
              disabled={!canEdit}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Buttons ({buttons.length}/3)
              </span>
              {canEdit && buttons.length < 3 && (
                <button
                  type="button"
                  onClick={() =>
                    set({
                      buttons: [
                        ...buttons,
                        {
                          reply_id: `option_${buttons.length + 1}`,
                          title: `Option ${buttons.length + 1}`,
                          next_node_key: '',
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add button
                </button>
              )}
            </div>
            {err('buttons') && <p className="text-xs text-destructive">{err('buttons')}</p>}

            {buttons.map((b, i) => (
              <div key={i} className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Button {i + 1}</span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => set({ buttons: buttons.filter((_, bi) => bi !== i) })}
                      className="text-muted-foreground transition-colors hover:text-destructive"
                      title="Remove button"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <TextField
                    label="Label"
                    value={str(b?.title)}
                    onChange={(v) => patchButton(i, { title: v })}
                    maxLength={20}
                    error={err(`buttons[${i}].title`)}
                    disabled={!canEdit}
                  />
                  <TextField
                    label="Reply id"
                    value={str(b?.reply_id)}
                    onChange={(v) => patchButton(i, { reply_id: v })}
                    hint="WhatsApp sends this back when tapped"
                    error={err(`buttons[${i}].reply_id`)}
                    disabled={!canEdit}
                  />
                </div>
                <NodeKeySelect
                  label="Goes to"
                  value={str(b?.next_node_key)}
                  onChange={(v) => patchButton(i, { next_node_key: v })}
                  nodes={nodeOptions}
                  excludeKey={node.node_key}
                  error={err(`buttons[${i}].next_node_key`)}
                  disabled={!canEdit}
                />
              </div>
            ))}
          </div>
        </div>
      )
    }

    case 'send_list': {
      const sections = Array.isArray(cfg.sections) ? (cfg.sections as any[]) : []
      const patchSection = (si: number, patch: Record<string, unknown>) =>
        set({ sections: sections.map((s, i) => (i === si ? { ...s, ...patch } : s)) })
      const patchRow = (si: number, ri: number, patch: Record<string, unknown>) =>
        patchSection(si, {
          rows: (sections[si]?.rows ?? []).map((r: any, i: number) =>
            i === ri ? { ...r, ...patch } : r
          ),
        })
      const totalRows = sections.reduce(
        (sum, s) => sum + (Array.isArray(s?.rows) ? s.rows.length : 0),
        0
      )

      return (
        <div className="space-y-3">
          <TextAreaField
            label="Body text"
            value={str(cfg.text)}
            onChange={(v) => set({ text: v })}
            error={err('text')}
            disabled={!canEdit}
          />
          <TextField
            label="List button label"
            value={str(cfg.button_label)}
            onChange={(v) => set({ button_label: v })}
            maxLength={20}
            hint="The label on the tap-to-open button"
            error={err('button_label')}
            disabled={!canEdit}
          />

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Sections · {totalRows}/10 rows
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={() =>
                  set({ sections: [...sections, { title: 'Section', rows: [] }] })
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <Plus className="h-3 w-3" /> Add section
              </button>
            )}
          </div>
          {err('sections') && <p className="text-xs text-destructive">{err('sections')}</p>}

          {sections.map((s, si) => {
            const rows = Array.isArray(s?.rows) ? s.rows : []
            return (
              <div key={si} className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <TextField
                      label={`Section ${si + 1} title`}
                      value={str(s?.title)}
                      onChange={(v) => patchSection(si, { title: v })}
                      maxLength={24}
                      disabled={!canEdit}
                    />
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => set({ sections: sections.filter((_, i) => i !== si) })}
                      className="mb-2 text-muted-foreground transition-colors hover:text-destructive"
                      title="Remove section"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {rows.map((r: any, ri: number) => (
                  <div key={ri} className="space-y-2 rounded-md border bg-background p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">Row {ri + 1}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            patchSection(si, { rows: rows.filter((_: any, i: number) => i !== ri) })
                          }
                          className="text-muted-foreground transition-colors hover:text-destructive"
                          title="Remove row"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <TextField
                        label="Title"
                        value={str(r?.title)}
                        onChange={(v) => patchRow(si, ri, { title: v })}
                        maxLength={24}
                        error={err(`sections[${si}].rows[${ri}].title`)}
                        disabled={!canEdit}
                      />
                      <TextField
                        label="Reply id"
                        value={str(r?.reply_id)}
                        onChange={(v) => patchRow(si, ri, { reply_id: v })}
                        error={err(`sections[${si}].rows[${ri}].reply_id`)}
                        disabled={!canEdit}
                      />
                    </div>
                    <TextField
                      label="Description (optional)"
                      value={str(r?.description)}
                      onChange={(v) => patchRow(si, ri, { description: v })}
                      maxLength={72}
                      disabled={!canEdit}
                    />
                    <NodeKeySelect
                      label="Goes to"
                      value={str(r?.next_node_key)}
                      onChange={(v) => patchRow(si, ri, { next_node_key: v })}
                      nodes={nodeOptions}
                      excludeKey={node.node_key}
                      error={err(`sections[${si}].rows[${ri}].next_node_key`)}
                      disabled={!canEdit}
                    />
                  </div>
                ))}

                {canEdit && totalRows < 10 && (
                  <button
                    type="button"
                    onClick={() =>
                      patchSection(si, {
                        rows: [
                          ...rows,
                          {
                            reply_id: `row_${totalRows + 1}`,
                            title: `Option ${totalRows + 1}`,
                            description: '',
                            next_node_key: '',
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Plus className="h-3 w-3" /> Add row
                  </button>
                )}
                {err(`sections[${si}].rows`) && (
                  <p className="text-xs text-destructive">{err(`sections[${si}].rows`)}</p>
                )}
              </div>
            )
          })}
        </div>
      )
    }

    case 'send_media':
      return (
        <div className="space-y-3">
          <SelectField
            label="Media type"
            value={(str(cfg.media_type) || 'image') as 'image' | 'video' | 'document'}
            onChange={(v) => set({ media_type: v })}
            options={[
              { value: 'image', label: 'Image' },
              { value: 'video', label: 'Video' },
              { value: 'document', label: 'Document' },
            ]}
            error={err('media_type')}
            disabled={!canEdit}
          />
          <TextField
            label="Media URL"
            value={str(cfg.media_url)}
            onChange={(v) => set({ media_url: v })}
            placeholder="https://…"
            hint="WhatsApp fetches this URL directly, so it must be public and https."
            error={err('media_url')}
            disabled={!canEdit}
          />
          <TextField
            label="Caption (optional)"
            value={str(cfg.caption)}
            onChange={(v) => set({ caption: v })}
            disabled={!canEdit}
          />
          {cfg.media_type === 'document' && (
            <TextField
              label="Filename (optional)"
              value={str(cfg.filename)}
              onChange={(v) => set({ filename: v })}
              hint="Shown to the recipient in their chat"
              disabled={!canEdit}
            />
          )}
          {nextPicker}
        </div>
      )

    case 'send_template':
      return (
        <div className="space-y-3">
          <TextField
            label="Template name"
            value={str(cfg.template_name)}
            onChange={(v) => set({ template_name: v })}
            hint="Must match an approved template in your Meta account."
            error={err('template_name')}
            disabled={!canEdit}
          />
          <TextField
            label="Language code"
            value={str(cfg.language) || 'en_US'}
            onChange={(v) => set({ language: v })}
            disabled={!canEdit}
          />
          <TemplateVariablesEditor
            variables={(cfg.variables as Record<string, string>) ?? {}}
            onChange={(v) => set({ variables: v })}
            disabled={!canEdit}
          />
          {nextPicker}
        </div>
      )

    case 'collect_input':
      return (
        <div className="space-y-3">
          <TextAreaField
            label="Question"
            value={str(cfg.prompt_text)}
            onChange={(v) => set({ prompt_text: v })}
            placeholder="What's your budget?"
            error={err('prompt_text')}
            disabled={!canEdit}
          />
          <TextField
            label="Save answer as"
            value={str(cfg.var_key)}
            onChange={(v) => set({ var_key: v })}
            placeholder="budget"
            hint="Reference it later as {{vars.budget}}"
            error={err('var_key')}
            disabled={!canEdit}
          />
          <SelectField
            label="Accept"
            value={(str(cfg.validation) || 'any') as 'any' | 'email' | 'phone' | 'number' | 'regex'}
            onChange={(v) => set({ validation: v })}
            options={[
              { value: 'any', label: 'Any text' },
              { value: 'email', label: 'An email address' },
              { value: 'phone', label: 'A phone number' },
              { value: 'number', label: 'A number' },
              { value: 'regex', label: 'A custom pattern' },
            ]}
            hint="Anything else re-asks the question, up to your fallback limit."
            disabled={!canEdit}
          />
          {cfg.validation === 'regex' && (
            <TextField
              label="Pattern"
              value={str(cfg.regex)}
              onChange={(v) => set({ regex: v })}
              placeholder="^[A-Z]{2}\\d{4}$"
              error={err('regex')}
              disabled={!canEdit}
            />
          )}
          {nextPicker}
        </div>
      )

    case 'condition': {
      const subject = str(cfg.subject) || 'message_text'
      const operator = str(cfg.operator) || 'contains'
      return (
        <div className="space-y-3">
          <SelectField
            label="Check"
            value={subject as any}
            onChange={(v) => set({ subject: v, subject_key: '' })}
            options={[
              { value: 'message_text', label: 'The last message text' },
              { value: 'var', label: 'A saved answer' },
              { value: 'tag', label: 'A contact tag' },
              { value: 'contact_field', label: 'A contact field' },
              { value: 'time_of_day', label: 'The time of day' },
            ]}
            error={err('subject')}
            disabled={!canEdit}
          />

          {subject === 'var' && (
            <TextField
              label="Variable name"
              value={str(cfg.subject_key)}
              onChange={(v) => set({ subject_key: v })}
              placeholder="budget"
              error={err('subject_key')}
              disabled={!canEdit}
            />
          )}
          {subject === 'tag' && (
            <SelectField
              label="Tag"
              value={str(cfg.subject_key)}
              onChange={(v) => set({ subject_key: v })}
              options={tags.map((t) => ({ value: t.id, label: t.name }))}
              placeholder="— pick a tag —"
              error={err('subject_key')}
              disabled={!canEdit}
            />
          )}
          {subject === 'contact_field' && (
            <SelectField
              label="Field"
              value={str(cfg.subject_key)}
              onChange={(v) => set({ subject_key: v })}
              options={[
                { value: 'name', label: 'Name' },
                { value: 'phone_number', label: 'Phone number' },
                { value: 'email', label: 'Email' },
                { value: 'company', label: 'Company' },
                { value: 'status', label: 'Conversation status' },
              ]}
              placeholder="— pick a field —"
              error={err('subject_key')}
              disabled={!canEdit}
            />
          )}
          {subject === 'time_of_day' && (
            <TextField
              label="Window (UTC)"
              value={str(cfg.subject_key)}
              onChange={(v) => set({ subject_key: v })}
              placeholder="09:00-17:00"
              hint="Over-midnight windows like 18:00-09:00 work too."
              error={err('subject_key')}
              disabled={!canEdit}
            />
          )}

          {subject !== 'time_of_day' && (
            <>
              <SelectField
                label="Comparison"
                value={operator as any}
                onChange={(v) => set({ operator: v })}
                options={[
                  { value: 'contains', label: 'contains' },
                  { value: 'equals', label: 'equals' },
                  { value: 'present', label: 'is present' },
                  { value: 'absent', label: 'is absent' },
                ]}
                error={err('operator')}
                disabled={!canEdit}
              />
              {(operator === 'contains' || operator === 'equals') && (
                <TextField
                  label="Value"
                  value={str(cfg.value)}
                  onChange={(v) => set({ value: v })}
                  error={err('value')}
                  disabled={!canEdit}
                />
              )}
            </>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <NodeKeySelect
              label="If true"
              value={str(cfg.true_next)}
              onChange={(v) => set({ true_next: v })}
              nodes={nodeOptions}
              excludeKey={node.node_key}
              error={err('true_next')}
              disabled={!canEdit}
            />
            <NodeKeySelect
              label="If false"
              value={str(cfg.false_next)}
              onChange={(v) => set({ false_next: v })}
              nodes={nodeOptions}
              excludeKey={node.node_key}
              error={err('false_next')}
              disabled={!canEdit}
            />
          </div>
        </div>
      )
    }

    case 'set_tag':
      return (
        <div className="space-y-3">
          <SelectField
            label="Action"
            value={(str(cfg.mode) || 'add') as 'add' | 'remove'}
            onChange={(v) => set({ mode: v })}
            options={[
              { value: 'add', label: 'Add tag' },
              { value: 'remove', label: 'Remove tag' },
            ]}
            error={err('mode')}
            disabled={!canEdit}
          />
          <SelectField
            label="Tag"
            value={str(cfg.tag_id)}
            onChange={(v) => set({ tag_id: v })}
            options={tags.map((t) => ({ value: t.id, label: t.name }))}
            placeholder={tags.length ? '— pick a tag —' : 'No tags yet — create one in the CRM'}
            error={err('tag_id')}
            disabled={!canEdit}
          />
          {nextPicker}
        </div>
      )

    case 'wait':
      return (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Pauses the run. It resumes on the next scheduled sweep after the delay, so treat the
            timing as approximate rather than exact.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Wait for"
              value={Number(cfg.amount ?? 1)}
              onChange={(v) => set({ amount: v })}
              min={1}
              error={err('amount')}
              disabled={!canEdit}
            />
            <SelectField
              label="Unit"
              value={(str(cfg.unit) || 'hours') as 'minutes' | 'hours' | 'days'}
              onChange={(v) => set({ unit: v })}
              options={[
                { value: 'minutes', label: 'Minutes' },
                { value: 'hours', label: 'Hours' },
                { value: 'days', label: 'Days' },
              ]}
              error={err('unit')}
              disabled={!canEdit}
            />
          </div>
          {nextPicker}
        </div>
      )

    case 'webhook':
      return (
        <div className="space-y-3">
          <TextField
            label="URL"
            value={str(cfg.url)}
            onChange={(v) => set({ url: v })}
            placeholder="https://example.com/hook"
            hint="Must be a public address — internal and loopback hosts are refused."
            error={err('url')}
            disabled={!canEdit}
          />
          <TextAreaField
            label="Request body (optional)"
            value={str(cfg.body_template)}
            onChange={(v) => set({ body_template: v })}
            placeholder='{"budget": "{{vars.budget}}"}'
            hint="Leave blank to post a snapshot of the run's saved answers."
            disabled={!canEdit}
          />
          <TextField
            label="Save response as (optional)"
            value={str(cfg.save_response_as)}
            onChange={(v) => set({ save_response_as: v })}
            placeholder="api_result"
            hint="Stores the JSON response so later conditions can read it."
            error={err('save_response_as')}
            disabled={!canEdit}
          />
          {nextPicker}
        </div>
      )

    case 'create_ticket':
      return (
        <div className="space-y-3">
          <TextField
            label="Ticket subject"
            value={str(cfg.subject)}
            onChange={(v) => set({ subject: v })}
            placeholder="Viewing request: {{vars.property}}"
            error={err('subject')}
            disabled={!canEdit}
          />
          <TextAreaField
            label="First message (optional)"
            value={str(cfg.message)}
            onChange={(v) => set({ message: v })}
            hint="Defaults to the contact's last message."
            disabled={!canEdit}
          />
          {nextPicker}
        </div>
      )

    case 'handoff':
      return (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Ends the run, pauses the AI for this contact, and moves the conversation into the
            pending queue for a human.
          </p>
          <TextAreaField
            label="Internal note (optional)"
            value={str(cfg.note)}
            onChange={(v) => set({ note: v })}
            hint="Recorded on the run log — the customer never sees it."
            disabled={!canEdit}
          />
        </div>
      )

    case 'end':
      return (
        <p className="text-xs text-muted-foreground">
          Ends the run cleanly. The contact can start the flow again later if its trigger matches.
        </p>
      )

    default:
      return null
  }
}

/**
 * Meta templates take positional parameters ({{1}}, {{2}}, …), so the
 * editor is a numbered list rather than a free key/value map — a
 * mis-keyed name would silently shift every placeholder.
 */
function TemplateVariablesEditor({
  variables,
  onChange,
  disabled,
}: {
  variables: Record<string, string>
  onChange: (v: Record<string, string>) => void
  disabled?: boolean
}) {
  const keys = Object.keys(variables).sort((a, b) => Number(a) - Number(b))

  return (
    <Field label="Template variables" hint="Filled into {{1}}, {{2}}, … in order.">
      <div className="space-y-2">
        {keys.map((k) => (
          <div key={k} className="flex items-center gap-2">
            <span className="w-10 shrink-0 text-xs text-muted-foreground">{`{{${k}}}`}</span>
            <input
              className="input-field h-9 flex-1 text-sm"
              value={variables[k]}
              onChange={(e) => onChange({ ...variables, [k]: e.target.value })}
              disabled={disabled}
            />
            {!disabled && (
              <button
                type="button"
                onClick={() => {
                  const next = { ...variables }
                  delete next[k]
                  onChange(next)
                }}
                className="text-muted-foreground transition-colors hover:text-destructive"
                title="Remove variable"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        {!disabled && (
          <button
            type="button"
            onClick={() => onChange({ ...variables, [String(keys.length + 1)]: '' })}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <Plus className="h-3 w-3" /> Add variable
          </button>
        )}
      </div>
    </Field>
  )
}
