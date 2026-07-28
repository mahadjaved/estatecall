'use client'

/**
 * Settings → Your profile → Account details (read-only).
 *
 * Carries over the read-only "Login Email / Unique Identifier / Member
 * since" block from the old `admin/settings/page.tsx`. Kept as its own
 * registration (rather than folded into `profile.setting.tsx`) so it can
 * order independently within the `profile` category.
 */

import { useEffect, useState } from 'react'
import { IdCard } from 'lucide-react'

import { createClient } from '@/lib/supabase/client'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.profile,
  key: 'account-details',
  order: 2,
}

export default function AccountDetailsSetting() {
  const [email, setEmail] = useState<string | null>(null)
  const [id, setId] = useState<string | null>(null)
  const [createdAt, setCreatedAt] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const supabase = createClient()
    if (!supabase) return
    supabase.auth.getUser().then(({ data }: { data: { user: { id: string; email?: string | null; created_at?: string } | null } }) => {
      const user = data.user
      if (cancelled || !user) return
      setEmail(user.email ?? null)
      setId(user.id)
      setCreatedAt(user.created_at ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <IdCard className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Account details</h3>
      </div>
      <div className="space-y-0 divide-y">
        <Row label="Login email" value={email ?? '—'} />
        <Row label="Unique identifier" value={id ?? '—'} mono />
        <Row
          label="Member since"
          value={createdAt ? new Date(createdAt).toLocaleDateString(undefined, { dateStyle: 'long' }) : '—'}
        />
      </div>
    </div>
  )
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between py-2.5 text-sm">
      <span className="font-medium text-muted-foreground">{label}</span>
      <span className={mono ? 'font-mono text-xs text-muted-foreground' : 'font-semibold text-foreground'}>{value}</span>
    </div>
  )
}
