'use client'

import { useEffect, useState } from 'react'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'
import { Switch } from '@/components/ui/switch'
import {
  useStickySidebar,
  STICKY_SIDEBAR_STORAGE_KEY,
  STICKY_SIDEBAR_EVENT,
} from '@/hooks/use-sticky-sidebar'
import { useDockMode } from '@/hooks/use-dock-mode'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'

export const setting: SettingRegistration = {
  category: CATEGORY.experimental,
  key: 'sticky-sidebar',
  order: 1,
}

export default function ExperimentalStickySidebarSetting() {
  const sticky = useStickySidebar()
  const dockMode = useDockMode()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  const dockActive = mounted && dockMode

  const toggle = (checked: boolean) => {
    try {
      localStorage.setItem(STICKY_SIDEBAR_STORAGE_KEY, String(checked))
    } catch {}
    window.dispatchEvent(new CustomEvent(STICKY_SIDEBAR_EVENT, { detail: checked }))
    saveDashboardPreference({ sidebar_sticky: checked })
  }

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-start justify-between gap-6 p-5">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-foreground">Sticky sidebar</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Turn the sidebar into a normal, full-height sidebar that sits flush against the edge
            of the screen, instead of floating as a rounded panel with margins.
          </p>
          {dockActive && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Inactive while Bottom dock is enabled.
            </p>
          )}
        </div>
        <div className="shrink-0 pt-0.5">
          <Switch
            checked={mounted ? sticky : false}
            disabled={dockActive}
            onCheckedChange={toggle}
            aria-label="Sticky sidebar"
          />
        </div>
      </div>
    </div>
  )
}
