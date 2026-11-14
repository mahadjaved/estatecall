'use client'

import { useEffect, useState } from 'react'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'
import { Switch } from '@/components/ui/switch'
import { persistDockMode, useDockMode } from '@/hooks/use-dock-mode'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'

export const setting: SettingRegistration = {
  category: CATEGORY.experimental,
  key: 'dock-navigation',
  order: 3,
}

export default function ExperimentalDockNavigationSetting() {
  const dockMode = useDockMode()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  const toggle = (checked: boolean) => {
    persistDockMode(checked)
    saveDashboardPreference({ dock_mode: checked })
  }

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-start justify-between gap-6 p-5">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-foreground">Bottom dock</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Replace the CRM sidebar with a floating dock at the bottom of the screen. Disables
            the sidebar and expands the main workspace across the full width.
          </p>
        </div>
        <div className="shrink-0 pt-0.5">
          <Switch
            checked={mounted ? dockMode : false}
            onCheckedChange={toggle}
            aria-label="Bottom dock"
          />
        </div>
      </div>
    </div>
  )
}
