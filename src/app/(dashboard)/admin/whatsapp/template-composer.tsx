'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ApprovedTemplate } from '@/lib/whatsapp/graph'
import { renderTemplate, templateSlots } from '@/lib/whatsapp/templates'

export interface TemplateSelection {
  templateId: string
  templateName: string
  templateLanguage: string
  templateValues: Record<string, string>
}

export default function TemplateComposer({ busy, onSend }: {
  busy: boolean
  onSend: (selection: TemplateSelection) => void
}) {
  const [templates, setTemplates] = useState<ApprovedTemplate[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const selected = templates.find((template) => template.id === selectedId)
  const slots = selected ? templateSlots(selected) : null

  const load = useCallback(async (after?: string, signal?: AbortSignal) => {
    setLoading(true)
    setError('')
    try {
      const query = new URLSearchParams()
      if (after) query.set('after', after)
      const response = await fetch(`/api/whatsapp/templates?${query}`, { signal })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not load templates')
      if (signal?.aborted) return
      setTemplates((old) => after
        ? [...new Map([...old, ...data.templates as ApprovedTemplate[]].map((row) => [row.id, row])).values()]
        : data.templates)
      setCursor(data.nextCursor)
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : 'Could not load templates')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(undefined, controller.signal)
    return () => controller.abort()
  }, [load])

  return (
    <div className="space-y-3">
      <label className="block text-sm">
        Approved template
        <select className="mt-1 block w-full rounded border bg-background p-2" value={selectedId}
          disabled={busy || (!templates.length && loading)} onChange={(event) => {
            setSelectedId(event.target.value)
            setValues({})
          }}>
          <option value="">{loading ? 'Loading templates' : 'Choose a template'}</option>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>{template.name} ({template.language})</option>
          ))}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {(cursor || error) && (
        <button type="button" className="text-sm underline" disabled={loading || busy}
          onClick={() => void load(cursor ?? undefined)}>
          {error ? 'Retry' : 'Load more templates'}
        </button>
      )}
      {!error && !loading && !templates.length && <p className="text-sm">No supported approved templates found.</p>}
      {slots?.map((slot) => (
        <label key={slot.key} className="block text-sm capitalize">
          {slot.key === 'header:media'
            ? `Header ${slot.parameter} URL`
            : slot.component === 'button' ? `Button ${(slot.index ?? 0) + 1} URL suffix` : `${slot.component} ${slot.parameter}`}
          <input className="mt-1 block w-full rounded border bg-background p-2" value={values[slot.key] || ''}
            disabled={busy} onChange={(event) => setValues({ ...values, [slot.key]: event.target.value })} />
        </label>
      ))}
      {selected && (
        <>
          <p className="whitespace-pre-wrap rounded bg-muted p-3 text-sm">{renderTemplate(selected, values)}</p>
          <button type="button" className="btn-primary disabled:opacity-50"
            disabled={busy || !slots?.every((slot) => values[slot.key]?.trim())}
            onClick={() => onSend({
              templateId: selected.id, templateName: selected.name,
              templateLanguage: selected.language, templateValues: values,
            })}>
            {busy ? 'Sending' : 'Send template'}
          </button>
        </>
      )}
    </div>
  )
}
