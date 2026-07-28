'use client'

/**
 * Settings → Fields & tags → Tags.
 *
 * `/api/crm/tags` GET/POST/DELETE already existed and is fully wired to
 * the WhatsApp contact sidebar's inline tag creator; there was no
 * standalone tag-management screen anywhere (Step 2 audit gap). This
 * closes it.
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Plus, Tag as TagIcon, X } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useBusinessRole } from '@/hooks/use-business-role'
import { hasMinRole } from '@/lib/business/access'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.fields,
  key: 'tag-manager',
  order: 1,
}

interface Tag {
  id: string
  business_id: string
  name: string
  color: string
  created_at: string
}

const PRESET_COLORS = [
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
]

export default function TagManagerSetting() {
  const { role } = useBusinessRole()
  const canEdit = hasMinRole(role, 'agent')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [tags, setTags] = useState<Tag[]>([])
  const [name, setName] = useState('')
  const [color, setColor] = useState(PRESET_COLORS[3])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/crm/tags', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) setTags(data.tags || [])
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
      addToast({ title: 'Tag name is required', type: 'error', variant: 'compact' })
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/crm/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, color }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        addToast({ title: data.error || 'Could not create the tag', type: 'error', variant: 'compact' })
        return
      }
      setTags((prev) => [...prev.filter((t) => t.id !== data.tag.id), data.tag])
      setName('')
      addToast({ title: 'Tag created', type: 'success', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    setTags((prev) => prev.filter((t) => t.id !== id))
    const res = await fetch(`/api/crm/tags?id=${id}`, { method: 'DELETE' })
    if (!res.ok) {
      addToast({ title: 'Could not delete the tag', type: 'error', variant: 'compact' })
      void load()
    }
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <TagIcon className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Tags</h3>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      ) : tags.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <span
              key={tag.id}
              className="group inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium"
              style={{ backgroundColor: `${tag.color}20`, color: tag.color, border: `1px solid ${tag.color}40` }}
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: tag.color }} />
              {tag.name}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => remove(tag.id)}
                  aria-label={`Delete ${tag.name}`}
                  className="ml-0.5 rounded-full p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No tags yet.</p>
      )}

      {canEdit && (
        <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t pt-4">
          <input
            className="input-field min-w-[160px] flex-1"
            placeholder="New tag name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create()
            }}
            disabled={saving}
            maxLength={40}
          />
          <div className="flex gap-1.5">
            {PRESET_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={`Use color ${c}`}
                aria-pressed={color === c}
                className="size-6 rounded-md transition-transform hover:scale-110"
                style={{
                  backgroundColor: c,
                  outline: color === c ? '2px solid var(--primary)' : 'none',
                  outlineOffset: '2px',
                }}
              />
            ))}
          </div>
          <button type="button" className="btn-secondary shrink-0" onClick={create} disabled={saving || !name.trim()}>
            {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
            Add tag
          </button>
        </div>
      )}
    </div>
  )
}
