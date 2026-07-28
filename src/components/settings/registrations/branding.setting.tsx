'use client'

/**
 * Settings → Branding.
 *
 * Controls the brand name that appears across the dashboard sidebar,
 * email templates, chat widgets, and public-facing pages.
 */

import { useEffect, useState } from 'react'
import { Sparkles, Loader2 } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useBusinessRole } from '@/hooks/use-business-role'
import { hasMinRole } from '@/lib/business/access'
import { useBrandName, invalidateBrandName } from '@/hooks/use-brand-name'
import type { SettingCategory, SettingRegistration } from '@/lib/settings-registry'

const BRANDING_CATEGORY: SettingCategory = {
  id: 'branding',
  label: 'Branding',
  icon: Sparkles,
  group: 'workspace',
  order: 0,
}

export const setting: SettingRegistration = {
  category: BRANDING_CATEGORY,
  key: 'brand-name',
  order: 1,
}

export default function BrandNameSetting() {
  const { role } = useBusinessRole()
  const canEdit = hasMinRole(role, 'admin')
  const { brandName, loading } = useBrandName()

  const [value, setValue] = useState(brandName)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setValue(brandName)
  }, [brandName])

  const dirty = value.trim() !== brandName

  const save = async () => {
    const trimmed = value.trim()
    if (!trimmed) {
      addToast({ title: 'Brand name is required', type: 'error', variant: 'compact' })
      return
    }

    setSaving(true)
    try {
      const res = await fetch('/api/account/brand', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand_name: trimmed }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        addToast({ title: data.error || 'Could not save the brand name', type: 'error', variant: 'compact' })
        return
      }
      invalidateBrandName()
      addToast({ title: 'Brand name saved — refresh to see changes everywhere', type: 'success', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Sparkles className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Brand name</h3>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Displayed in the sidebar, email notifications, chat widgets, and public pages.
      </p>

      <div className="flex flex-col gap-3 sm:max-w-md">
        <input
          className="input-field"
          placeholder="Your Brand Name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={!canEdit || loading}
          maxLength={100}
        />
        {!canEdit && <p className="text-xs text-muted-foreground">Only owners and admins can change this.</p>}
        {canEdit && (
          <button type="button" className="btn-primary self-start" onClick={save} disabled={saving || !dirty}>
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Save
          </button>
        )}
      </div>
    </div>
  )
}
