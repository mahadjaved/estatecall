'use client'

import { useState } from 'react'
import { interactiveMessage, type InteractiveMessage } from '@/lib/whatsapp/interactive'

export default function InteractiveComposer({ initial, onSend }: {
  initial: InteractiveMessage | null
  onSend: (message: InteractiveMessage) => Promise<void>
}) {
  const [type, setType] = useState<'buttons' | 'list'>(initial?.type ?? 'buttons')
  const [body, setBody] = useState(initial?.body ?? '')
  const [options, setOptions] = useState(initial?.options.map((option) => option.title).join('\n') ?? '')
  const [buttonLabel, setButtonLabel] = useState(initial?.type === 'list' ? initial.buttonLabel : 'View options')
  const [shortcut, setShortcut] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const parsed = interactiveMessage.safeParse({
    type, body, buttonLabel,
    options: options.split('\n').map((line) => line.trim()).filter(Boolean)
      .map((title, index) => ({ title, id: initial?.options[index]?.id || `option-${index + 1}` })),
  })

  const submit = async (save: boolean) => {
    if (!parsed.success) return
    setBusy(true)
    setStatus('')
    try {
      const message = initial ? parsed.data : {
        ...parsed.data, options: parsed.data.options.map((option) => ({ ...option, id: crypto.randomUUID() })),
      }
      if (save) {
        const response = await fetch('/api/crm/quick-replies', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shortcut, body: message.body, interactive: message }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Could not save quick reply')
        setStatus('Quick reply saved')
        return
      }
      await onSend(message)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not submit interactive message')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <label className="block">Type
        <select className="input-field mt-1 block w-full" value={type} onChange={(event) =>
          setType(event.target.value === 'list' ? 'list' : 'buttons')}>
          <option value="buttons">Reply buttons</option>
          <option value="list">List</option>
        </select>
      </label>
      <label className="block">Message
        <textarea className="input-field mt-1 block w-full" value={body} maxLength={1024}
          onChange={(event) => setBody(event.target.value)} />
      </label>
      {type === 'list' && <label className="block">Open list button
        <input className="input-field mt-1 block w-full" value={buttonLabel} maxLength={20}
          onChange={(event) => setButtonLabel(event.target.value)} />
      </label>}
      <label className="block">Options, one per line
        <textarea className="input-field mt-1 block w-full" value={options}
          onChange={(event) => setOptions(event.target.value)} />
      </label>
      <p>{type === 'buttons' ? 'Up to 3 options, 20 characters per option' : 'Up to 10 options, 24 characters per option'}</p>
      {parsed.success && <div className="rounded border p-2">
        <p className="whitespace-pre-wrap">{parsed.data.body}</p>
        {parsed.data.options.map((option) => <div key={option.id} className="mt-1 rounded bg-muted p-1">{option.title}</div>)}
      </div>}
      <label className="block">Quick reply shortcut
        <input className="input-field mt-1 block w-full" value={shortcut}
          onChange={(event) => setShortcut(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={!parsed.success || busy} onClick={() => void submit(false)}>
          Send
        </button>
        <button type="button" className="underline" disabled={!parsed.success || busy || !shortcut.trim()}
          onClick={() => void submit(true)}>Save quick reply</button>
      </div>
      {status && <p role="status">{status}</p>}
    </div>
  )
}
