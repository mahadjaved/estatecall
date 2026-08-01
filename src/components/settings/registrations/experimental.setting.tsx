'use client'

/**
 * Settings → Experimental — a home for in-progress, opt-in features.
 *
 * This is the registry's "zero-touch" path in action: the `setting` object
 * declares a brand-new category AND a brand-new group inline, so the rail and
 * overview pick it up automatically without any edit to
 * `src/lib/settings-registry/categories.ts`.
 *
 * The one toggle it ships right now is **Sticky sidebar**: when enabled the
 * dashboard sidebar stops floating as a rounded, inset card and becomes a
 * normal full-height sidebar stuck to the side of the viewport.
 */

import { FlaskConical } from 'lucide-react'

import { useSidebarSticky, setSidebarSticky } from '@/hooks/use-sidebar-sticky'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import type { SettingRegistration } from '@/lib/settings-registry'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'

export const setting: SettingRegistration = {
  category: {
    id: 'experimental',
    label: 'Experimental',
    icon: FlaskConical,
    group: 'experimental',
    order: 1,
  },
  key: 'experimental-panel',
  order: 1,
}

export default function ExperimentalSetting() {
  const sticky = useSidebarSticky()

  const handleStickyChange = (checked: boolean) => {
    setSidebarSticky(checked)
    saveDashboardPreference({ sidebar_sticky: checked })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FlaskConical className="size-4 text-muted-foreground" /> Experimental
        </CardTitle>
        <CardDescription>
          In-progress features that are safe to try but may change. Expect rough edges.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4 rounded-xl border bg-muted/20 p-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="sticky-sidebar" className="text-sm font-semibold">
                Sticky sidebar
              </Label>
              <Badge variant="secondary" className="text-[10px] font-medium">
                Experimental
              </Badge>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Turn the sidebar into a normal, full-height sidebar that sits flush
              against the edge of the screen, instead of floating as a rounded
              panel with margins.
            </p>
          </div>
          <Switch
            id="sticky-sidebar"
            checked={sticky}
            onCheckedChange={handleStickyChange}
            aria-label="Toggle sticky sidebar"
          />
        </div>
      </CardContent>
    </Card>
  )
}
