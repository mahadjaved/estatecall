'use client'

import { FieldLabel } from './ui'
import type { CustomFieldRef, DraftStep, TagRef } from './types'

interface Props {
  step: DraftStep
  tags: TagRef[]
  customFields: CustomFieldRef[]
  onChange: (config: Record<string, unknown>) => void
}

const selectStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  fontSize: '13px',
  borderRadius: '8px',
  border: '1px solid var(--border)',
  background: '#fff',
  color: 'var(--text-1)',
}

/** Renders the config form for a single step type. */
export default function StepEditor({ step, tags, customFields, onChange }: Props) {
  const cfg = step.step_config
  const set = (patch: Record<string, unknown>) => onChange({ ...cfg, ...patch })

  switch (step.step_type) {
    case 'send_message':
      return (
        <div>
          <FieldLabel hint="Use {{contact.name}}, {{message.text}} or {{automation.name}} to personalise.">
            Message
          </FieldLabel>
          <textarea
            className="input-field"
            rows={4}
            value={String(cfg.text ?? '')}
            onChange={(e) => set({ text: e.target.value })}
            placeholder="Hi {{contact.name}}, thanks for getting in touch…"
            style={{ resize: 'vertical', lineHeight: 1.6 }}
          />
          <div className="text-[11px]" style={{ color: 'var(--text-4)', marginTop: '4px' }}>
            {String(cfg.text ?? '').length}/4000
          </div>
        </div>
      )

    case 'send_template':
      return (
        <div style={{ display: 'grid', gap: '12px' }}>
          <div>
            <FieldLabel hint="The exact name of an approved template in your Meta Business account.">
              Template name
            </FieldLabel>
            <input
              className="input-field"
              value={String(cfg.template_name ?? '')}
              onChange={(e) => set({ template_name: e.target.value })}
              placeholder="viewing_reminder"
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px' }}>
            <div>
              <FieldLabel>Language</FieldLabel>
              <input
                className="input-field"
                value={String(cfg.language ?? 'en_US')}
                onChange={(e) => set({ language: e.target.value })}
              />
            </div>
            <div>
              <FieldLabel hint="Comma separated, in {{1}} {{2}} order.">Body variables</FieldLabel>
              <input
                className="input-field"
                value={(Array.isArray(cfg.parameters) ? (cfg.parameters as string[]) : []).join(', ')}
                onChange={(e) =>
                  set({
                    parameters: e.target.value
                      .split(',')
                      .map((v) => v.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="{{contact.name}}, 14:30"
              />
            </div>
          </div>
        </div>
      )

    case 'add_tag':
    case 'remove_tag':
      return (
        <div>
          <FieldLabel hint={tags.length === 0 ? 'Create tags from the WhatsApp inbox sidebar first.' : undefined}>
            Tag
          </FieldLabel>
          <select style={selectStyle} value={String(cfg.tag_id ?? '')} onChange={(e) => set({ tag_id: e.target.value })}>
            <option value="">Select a tag…</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      )

    case 'assign_conversation':
      return (
        <div>
          <FieldLabel hint="Assigning also fires any “Conversation assigned” automations.">Assign to</FieldLabel>
          <select style={selectStyle} value={String(cfg.mode ?? 'owner')} onChange={(e) => set({ mode: e.target.value })}>
            <option value="owner">The account owner</option>
            <option value="unassign">Nobody (clear assignment)</option>
          </select>
        </div>
      )

    case 'update_contact_field':
      return (
        <div style={{ display: 'grid', gap: '12px' }}>
          <div>
            <FieldLabel>Field</FieldLabel>
            <select style={selectStyle} value={String(cfg.field ?? 'name')} onChange={(e) => set({ field: e.target.value })}>
              <option value="name">Name</option>
              <option value="email">Email</option>
              <option value="company">Company</option>
              {customFields.map((f) => (
                <option key={f.id} value={`custom:${f.id}`}>
                  {f.name} (custom)
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel hint="Supports {{message.text}} and {{contact.*}} placeholders.">Value</FieldLabel>
            <input
              className="input-field"
              value={String(cfg.value ?? '')}
              onChange={(e) => set({ value: e.target.value })}
            />
          </div>
        </div>
      )

    case 'update_lead_status':
      return (
        <div>
          <FieldLabel hint="Updates the CRM lead linked to this WhatsApp contact.">Lead status</FieldLabel>
          <select
            style={selectStyle}
            value={String(cfg.status ?? 'contacted')}
            onChange={(e) => set({ status: e.target.value })}
          >
            <option value="new">New</option>
            <option value="contacted">Contacted</option>
            <option value="qualified">Qualified</option>
            <option value="converted">Converted</option>
            <option value="lost">Lost</option>
          </select>
        </div>
      )

    case 'set_conversation_status':
      return (
        <div>
          <FieldLabel hint="Controls which inbox filter the thread appears under.">Conversation status</FieldLabel>
          <select
            style={selectStyle}
            value={String(cfg.status ?? 'pending')}
            onChange={(e) => set({ status: e.target.value })}
          >
            <option value="open">Open</option>
            <option value="pending">Pending (needs a human)</option>
            <option value="closed">Closed</option>
          </select>
        </div>
      )

    case 'notify_team':
      return (
        <div style={{ display: 'grid', gap: '12px' }}>
          <div>
            <FieldLabel>Title</FieldLabel>
            <input
              className="input-field"
              value={String(cfg.title ?? '')}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="Hot lead on WhatsApp"
            />
          </div>
          <div>
            <FieldLabel hint="Shown in the notification bell and the notifications page.">Description</FieldLabel>
            <input
              className="input-field"
              value={String(cfg.description ?? '')}
              onChange={(e) => set({ description: e.target.value })}
              placeholder="{{contact.name}} asked about pricing"
            />
          </div>
        </div>
      )

    case 'pause_ai':
      return (
        <div className="text-[12px]" style={{ color: 'var(--text-3)', lineHeight: 1.6 }}>
          The AI assistant stops replying to this conversation. Everything still lands in the inbox for a human to
          answer — resume it from the contact sidebar or with a “Resume AI assistant” step.
        </div>
      )

    case 'resume_ai':
      return (
        <div className="text-[12px]" style={{ color: 'var(--text-3)', lineHeight: 1.6 }}>
          Re-arms the AI on this conversation and resets its per-conversation reply counter.
        </div>
      )

    case 'wait':
      return (
        <div>
          <FieldLabel hint="Waits are resumed by the scheduler, so the minimum is one minute.">Wait for</FieldLabel>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              className="input-field"
              type="number"
              min={1}
              value={Number(cfg.amount ?? 10)}
              onChange={(e) => set({ amount: Number(e.target.value) })}
              style={{ maxWidth: '110px' }}
            />
            <select
              style={{ ...selectStyle, maxWidth: '160px' }}
              value={String(cfg.unit ?? 'minutes')}
              onChange={(e) => set({ unit: e.target.value })}
            >
              <option value="minutes">minutes</option>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </select>
          </div>
        </div>
      )

    case 'condition': {
      const subject = String(cfg.subject ?? 'message_content')
      return (
        <div style={{ display: 'grid', gap: '12px' }}>
          <div>
            <FieldLabel>Check</FieldLabel>
            <select style={selectStyle} value={subject} onChange={(e) => set({ subject: e.target.value })}>
              <option value="message_content">The message contains…</option>
              <option value="tag_presence">The contact has a tag</option>
              <option value="contact_field">A contact field equals…</option>
              <option value="conversation_status">The conversation status is…</option>
              <option value="time_of_day">The time is within a window</option>
            </select>
          </div>

          {subject === 'message_content' && (
            <div>
              <FieldLabel>Text to look for</FieldLabel>
              <input
                className="input-field"
                value={String(cfg.value ?? '')}
                onChange={(e) => set({ value: e.target.value })}
                placeholder="mortgage"
              />
            </div>
          )}

          {subject === 'tag_presence' && (
            <div>
              <FieldLabel>Tag</FieldLabel>
              <select style={selectStyle} value={String(cfg.operand ?? '')} onChange={(e) => set({ operand: e.target.value })}>
                <option value="">Select a tag…</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {subject === 'contact_field' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <FieldLabel>Field</FieldLabel>
                <select
                  style={selectStyle}
                  value={String(cfg.operand ?? 'email')}
                  onChange={(e) => set({ operand: e.target.value })}
                >
                  <option value="name">Name</option>
                  <option value="email">Email</option>
                  <option value="company">Company</option>
                  <option value="status">Conversation status</option>
                </select>
              </div>
              <div>
                <FieldLabel hint="Leave blank to check the field is simply filled in.">Equals</FieldLabel>
                <input
                  className="input-field"
                  value={String(cfg.value ?? '')}
                  onChange={(e) => set({ value: e.target.value })}
                />
              </div>
            </div>
          )}

          {subject === 'conversation_status' && (
            <div>
              <FieldLabel>Status is</FieldLabel>
              <select style={selectStyle} value={String(cfg.value ?? 'open')} onChange={(e) => set({ value: e.target.value })}>
                <option value="open">Open</option>
                <option value="pending">Pending</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          )}

          {subject === 'time_of_day' && (
            <div>
              <FieldLabel hint="24-hour clock. Windows may wrap past midnight, e.g. 18:00-09:00 for out of hours.">
                Time window
              </FieldLabel>
              <input
                className="input-field"
                value={String(cfg.operand ?? '')}
                onChange={(e) => set({ operand: e.target.value })}
                placeholder="18:00-09:00"
                style={{ maxWidth: '200px' }}
              />
            </div>
          )}
        </div>
      )
    }

    case 'send_webhook':
      return (
        <div style={{ display: 'grid', gap: '12px' }}>
          <div>
            <FieldLabel hint="Must be a public https endpoint. Private and loopback addresses are rejected.">
              URL
            </FieldLabel>
            <input
              className="input-field"
              value={String(cfg.url ?? '')}
              onChange={(e) => set({ url: e.target.value })}
              placeholder="https://hooks.example.com/estatecall"
            />
          </div>
          <div>
            <FieldLabel hint="Leave blank to POST the default JSON payload (automation, trigger, contact, message).">
              Custom body
            </FieldLabel>
            <textarea
              className="input-field"
              rows={3}
              value={String(cfg.body_template ?? '')}
              onChange={(e) => set({ body_template: e.target.value })}
              placeholder={'{"phone": "{{contact.phone}}", "text": "{{message.text}}"}'}
              style={{ resize: 'vertical', fontFamily: 'ui-monospace, monospace', fontSize: '12px' }}
            />
          </div>
        </div>
      )

    default:
      return null
  }
}
