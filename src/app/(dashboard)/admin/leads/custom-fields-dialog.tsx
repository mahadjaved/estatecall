'use client'

/**
 * Custom fields manager, surfaced from the Clients page.
 *
 * Previously lived in Settings → Fields & tags, which meant leaving the page
 * you were working on to add a field you wanted to fill in. It is the same
 * `/api/crm/custom-fields` endpoint and the same Full Access gate — only the
 * entry point moved.
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SelectMenu } from '@/components/ui/select-menu'
import { useConfirm } from '@/components/ui/confirm-dialog'

const FIELD_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'select', label: 'Select' },
  { value: 'boolean', label: 'Yes / No' },
] as const

type FieldType = (typeof FIELD_TYPES)[number]['value']

interface CustomField {
  id: string
  business_id: string
  name: string
  field_type: FieldType
  options: string[]
  created_at: string
}

export function CustomFieldsDialog({
  open,
  onOpenChange,
  canEdit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  canEdit: boolean
}) {
  const confirm = useConfirm()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [fields, setFields] = useState<CustomField[]>([])
  const [name, setName] = useState('')
  const [fieldType, setFieldType] = useState<FieldType>('text')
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

  // Reload each time it opens so a field added elsewhere is not missed.
  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const create = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      addToast({ title: 'Field name is required', type: 'error', variant: 'compact' })
      return
    }
    const options =
      fieldType === 'select'
        ? optionsInput.split(',').map((option) => option.trim()).filter(Boolean)
        : []
    if (fieldType === 'select' && options.length === 0) {
      addToast({
        title: 'Add at least one option, comma-separated',
        type: 'error',
        variant: 'compact',
      })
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
        addToast({
          title: data.error || 'Could not create the field',
          type: 'error',
          variant: 'compact',
        })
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

  const remove = async (field: CustomField) => {
    const ok = await confirm({
      title: `Delete "${field.name}"?`,
      description: 'Values stored on contacts are removed too.',
      confirmLabel: 'Delete field',
      destructive: true,
    })
    if (!ok) return
    setFields((prev) => prev.filter((item) => item.id !== field.id))
    const res = await fetch(`/api/crm/custom-fields?id=${field.id}`, { method: 'DELETE' })
    if (!res.ok) {
      addToast({ title: 'Could not delete the field', type: 'error', variant: 'compact' })
      void load()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Custom fields</DialogTitle>
          <DialogDescription>
            Extra fields your team can fill in on any contact.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : fields.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">No custom fields yet.</p>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {fields.map((field) => (
              <div
                key={field.id}
                className="flex items-center gap-3 rounded-md border px-3 py-2.5"
              >
                <span className="text-sm font-medium">{field.name}</span>
                <Badge variant="secondary">
                  {FIELD_TYPES.find((type) => type.value === field.field_type)?.label}
                </Badge>
                {field.field_type === 'select' && field.options.length > 0 && (
                  <span className="truncate text-sm text-muted-foreground">
                    {field.options.join(', ')}
                  </span>
                )}
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => remove(field)}
                    aria-label={`Delete ${field.name}`}
                    className="ml-auto size-8 shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {canEdit ? (
          <div className="space-y-3 border-t pt-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
              <div className="space-y-2">
                <Label htmlFor="custom-field-name">Field name</Label>
                <Input
                  id="custom-field-name"
                  placeholder="e.g. Budget"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={saving}
                />
              </div>
              <div className="space-y-2">
                <Label>Type</Label>
                <SelectMenu
                  aria-label="Field type"
                  value={fieldType}
                  options={FIELD_TYPES.map((type) => ({ value: type.value, label: type.label }))}
                  onChange={(value) => setFieldType(value as FieldType)}
                  disabled={saving}
                />
              </div>
            </div>

            {fieldType === 'select' && (
              <div className="space-y-2">
                <Label htmlFor="custom-field-options">Options</Label>
                <Input
                  id="custom-field-options"
                  placeholder="Comma-separated, e.g. Cold, Warm, Hot"
                  value={optionsInput}
                  onChange={(event) => setOptionsInput(event.target.value)}
                  disabled={saving}
                />
              </div>
            )}

            <Button onClick={create} disabled={saving || !name.trim()} className="gap-2">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Add field
            </Button>
          </div>
        ) : (
          <p className="border-t pt-4 text-sm text-muted-foreground">
            Only owners and admins can manage custom fields.
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
