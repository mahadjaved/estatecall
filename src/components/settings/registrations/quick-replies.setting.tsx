'use client'

/**
 * Settings → Quick replies — manage the shortcut→body snippets used by the
 * inbox composer's "/" picker (`admin/whatsapp/quick-replies.tsx`).
 *
 * The `/api/crm/quick-replies` GET/POST/DELETE route already existed and
 * was fully wired to the picker; there was simply no standalone
 * management screen anywhere in the app (a real gap flagged in the Step 2
 * audit). This file both closes that gap and demonstrates the
 * registration mechanism — it is a normal `*.setting.tsx` file with no
 * edits made to any nav/page file to make it appear under "Quick
 * replies".
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Plus, Trash2, Zap } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useBusinessRole } from '@/hooks/use-business-role'
import { hasMinRole } from '@/lib/business/access'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.quickReplies,
  key: 'quick-replies-manager',
  order: 1,
}

interface QuickReply {
  id: string
  business_id: string
  shortcut: string
  body: string
  created_at: string
}

export default function QuickRepliesSetting() {
  const { role } = useBusinessRole()
  const canEdit = hasMinRole(role, 'agent')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [replies, setReplies] = useState<QuickReply[]>([])
  const [shortcut, setShortcut] = useState('')
  const [body, setBody] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/crm/quick-replies', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) setReplies(data.quick_replies || [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = async () => {
    const s = shortcut.trim().replace(/^\/+/, '')
    const b = body.trim()
    if (!s) {
      addToast({ title: 'Shortcut is required', type: 'error', variant: 'compact' })
      return
    }
    if (!b) {
      addToast({ title: 'Reply body is required', type: 'error', variant: 'compact' })
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/crm/quick-replies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shortcut: s, body: b }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        addToast({ title: data.error || 'Could not save the quick reply', type: 'error', variant: 'compact' })
        return
      }
      setReplies((prev) =>
        [...prev.filter((r) => r.id !== data.quick_reply.id), data.quick_reply].sort((a, b2) =>
          a.shortcut.localeCompare(b2.shortcut)
        )
      )
      setShortcut('')
      setBody('')
      addToast({ title: 'Quick reply saved', type: 'success', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    setReplies((prev) => prev.filter((r) => r.id !== id))
    const res = await fetch(`/api/crm/quick-replies?id=${id}`, { method: 'DELETE' })
    if (!res.ok) {
      addToast({ title: 'Could not delete the quick reply', type: 'error', variant: 'compact' })
      void load()
    }
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Zap className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Quick replies</h3>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Saved snippets your team can insert into the WhatsApp composer by typing "/".
      </p>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      ) : (
        <div className="space-y-2">
          {replies.length === 0 ? (
            <p className="text-sm text-muted-foreground">No quick replies yet.</p>
          ) : (
            replies.map((r) => (
              <div key={r.id} className="flex items-start gap-3 rounded-lg border px-3 py-2.5">
                <code className="shrink-0 rounded bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
                  /{r.shortcut}
                </code>
                <p className="min-w-0 flex-1 text-sm text-foreground">{r.body}</p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => remove(r.id)}
                    aria-label={`Delete /${r.shortcut}`}
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {canEdit && (
        <div className="mt-4 flex flex-col gap-2 border-t pt-4 sm:flex-row">
          <input
            className="input-field sm:w-40"
            placeholder="shortcut"
            value={shortcut}
            onChange={(e) => setShortcut(e.target.value)}
            disabled={saving}
          />
          <input
            className="input-field flex-1"
            placeholder="Message text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={saving}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create()
            }}
          />
          <button type="button" className="btn-secondary shrink-0" onClick={create} disabled={saving}>
            {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
            Add
          </button>
        </div>
      )}
    </div>
  )
}
