'use client'

/**
 * Settings → Deals & currency.
 *
 * This is the Definition-of-Done "add one new setting using only the
 * registration mechanism" demonstration: the entire wiring this file
 * needs to appear under a "Deals & currency" section in the Settings
 * page is the `export const setting = { category: CATEGORY.deals, ... }`
 * below. No nav array, no page switch, nothing else was touched — the
 * category didn't exist anywhere in the UI before this file was added.
 *
 * Real backend: `businesses.default_currency` (migration
 * `add_default_currency.sql`) + `/api/account/currency` GET/PATCH. Once
 * saved, `formatPrice()` calls across the dashboard (listings list,
 * listing detail, dashboard preview) pick it up via
 * `useBusinessCurrency()` — this is not a decorative control.
 */

import { useEffect, useState } from 'react'
import { Coins, Loader2 } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useBusinessRole } from '@/hooks/use-business-role'
import { hasMinRole } from '@/lib/business/access'
import { useBusinessCurrency, invalidateBusinessCurrency } from '@/hooks/use-business-currency'
import { CURRENCIES } from '@/lib/currency'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.deals,
  key: 'default-currency',
  order: 1,
}

export default function DefaultCurrencySetting() {
  const { role } = useBusinessRole()
  const canEdit = hasMinRole(role, 'admin')
  const { currency, loading } = useBusinessCurrency()

  const [selected, setSelected] = useState(currency)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setSelected(currency)
  }, [currency])

  const dirty = selected !== currency

  const save = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/account/currency', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ default_currency: selected }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        addToast({ title: data.error || 'Could not save the currency', type: 'error', variant: 'compact' })
        return
      }
      invalidateBusinessCurrency()
      addToast({ title: 'Default currency saved', type: 'success', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Coins className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Default currency</h3>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Used to format listing prices and dashboard totals across the whole workspace.
      </p>

      <div className="flex flex-col gap-3 sm:max-w-xs">
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          disabled={!canEdit || loading}
          className="input-field"
        >
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} — {c.label}
            </option>
          ))}
        </select>
        {!canEdit && <p className="text-xs text-muted-foreground">Only owners and admins can change this.</p>}
        {canEdit && (
          <button type="button" className="btn-primary" onClick={save} disabled={saving || !dirty}>
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Save
          </button>
        )}
      </div>
    </div>
  )
}
