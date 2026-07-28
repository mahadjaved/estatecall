'use client'

/**
 * Settings → Fields & tags → Custom fields.
 *
 * Backend gap closed by `src/app/api/crm/custom-fields/route.ts` — the
 * `custom_fields` table already existed (added for the wacrm CRM port)
 * but had no API route and no UI at all (Step 2 audit). Admin-gated:
 * the field catalogue is account-wide config, mirroring wacrm's
 * `CustomFieldsSettings` gating.
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Plus, Shield, SlidersHorizontal, Trash2 } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useBusinessRole } from '@/hooks/use-business-role'
import { hasMinRole } from '@/lib/business/access'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.fields,
  key: 'custom-fields-manager',
  order: 2,
}

const FIELD_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'select', label: 'Select' },
  { value: 'boolean', label: 'Yes / No' },
] as const

interface CustomField {
  id: string
  business_id: string
  name: string
  field_type: (typeof FIELD_TYPES)[number]['value']
  options: string[]
  created_at: string
}

export default function CustomFieldsSetting() {
  const { role, loading: roleLoading } = useBusinessRole()
  const canEdit = hasMinRole(role, 'admin')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [fields, setFields] = useState<CustomField[]>([])
  const [name, setName] = useState('')
  const [fieldType, setFieldType] = useState<CustomField['field_type']>('text')
  const [optionsInput, setOptionsInput] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/crm/custom-fields', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) setFields(data.fields || [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      addToast({ title: 'Field name is required', type: 'error', variant: 'compact' })
      return
    }
    const options = fieldType === 'select' ? optionsInput.split(',').map((o) => o.trim()).filter(Boolean) : []
    if (fieldType === 'select' && options.length === 0) {
      addToast({ title: 'Add at least one option, comma-separated', type: 'error', variant: 'compact' })
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/crm/custom-fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, field_type: fieldType, options }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        addToast({ title: data.error || 'Could not create the field', type: 'error', variant: 'compact' })
        return
      }
      setFields((prev) => [...prev, data.field])
      setName('')
      setOptionsInput('')
      addToast({ title: 'Custom field created', type: 'success', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    setFields((prev) => prev.filter((f) => f.id !== id))
    const res = await fetch(`/api/crm/custom-fields?id=${id}`, { method: 'DELETE' })
    if (!res.ok) {
      addToast({ title: 'Could not delete the field', type: 'error', variant: 'compact' })
      void load()
    }
  }

  if (roleLoading) return null
  if (!canEdit) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <div className="mb-2 flex items-center gap-2">
          <SlidersHorizontal className="size-4 text-primary" />
          <h3 className="text-base font-semibold text-foreground">Custom fields</h3>
          <span className="ml-auto inline-flex items-center gap-1 rounded-full border bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            <Shield className="size-3" /> Admin
          </span>
        </div>
        <p className="text-sm text-muted-foreground">Only owners and admins can manage custom fields.</p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <SlidersHorizontal className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Custom fields</h3>
        <span className="ml-auto inline-flex items-center gap-1 rounded-full border bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
          <Shield className="size-3" /> Admin
        </span>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Extra fields your team can fill in on any contact.
      </p>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      ) : fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">No custom fields yet.</p>
      ) : (
        <div className="space-y-2">
          {fields.map((f) => (
            <div key={f.id} className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
              <span className="text-sm font-medium text-foreground">{f.name}</span>
              <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {FIELD_TYPES.find((t) => t.value === f.field_type)?.label}
              </span>
              {f.field_type === 'select' && f.options.length > 0 && (
                <span className="truncate text-xs text-muted-foreground">{f.options.join(', ')}</span>
              )}
              <button
                type="button"
                onClick={() => remove(f.id)}
                aria-label={`Delete ${f.name}`}
                className="ml-auto shrink-0 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-2 border-t pt-4 sm:grid-cols-[1fr_auto_auto]">
        <input
          className="input-field"
          placeholder="Field name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={saving}
        />
        <select
          className="input-field"
          value={fieldType}
          onChange={(e) => setFieldType(e.target.value as CustomField['field_type'])}
          disabled={saving}
        >
          {FIELD_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <button type="button" className="btn-secondary shrink-0" onClick={create} disabled={saving || !name.trim()}>
          {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
          Add
        </button>
        {fieldType === 'select' && (
          <input
            className="input-field sm:col-span-3"
            placeholder="Options, comma-separated (e.g. Cold, Warm, Hot)"
            value={optionsInput}
            onChange={(e) => setOptionsInput(e.target.value)}
            disabled={saving}
          />
        )}
      </div>
    </div>
  )
}
