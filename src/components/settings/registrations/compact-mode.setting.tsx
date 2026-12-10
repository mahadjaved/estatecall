'use client'

import { useEffect, useState } from 'react'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'
import { Switch } from '@/components/ui/switch'
import {
  useCompactMode,
  persistCompactMode,
} from '@/hooks/use-compact-mode'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'

export const setting: SettingRegistration = {
  category: CATEGORY.experimental,
  key: 'compact-mode',
  order: 2,
}

export default function ExperimentalCompactModeSetting() {
  const compactMode = useCompactMode()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  const toggle = (checked: boolean) => {
    persistCompactMode(checked)
    saveDashboardPreference({ compact_mode: checked } as any)
  }

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-start justify-between gap-6 p-5">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-foreground">Compact mode</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Make the interface denser by scaling down lists, buttons, and inputs, so more information fits on the screen at once.
          </p>
        </div>
        <div className="shrink-0 pt-0.5">
          <Switch
            checked={mounted ? compactMode : false}
            onCheckedChange={toggle}
            aria-label="Compact mode"
          />
        </div>
      </div>
    </div>
  )
}
