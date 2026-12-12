'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { DashboardSkeleton } from '@/components/dashboard-skeleton'

import { useBusinessRole } from '@/hooks/use-business-role'
import { useModuleAccess } from '@/hooks/use-business-access'
import { useSettingsRegistry, groupSettings } from '@/lib/settings-registry'
import { SettingsRail } from './settings-rail'
import { SettingsOverview } from './settings-overview'
import { CategoryPanel } from './category-panel'

/**
 * The Settings page's entire information architecture — rail, overview,
 * and per-category panels — is derived here from the registry. There is
 * no hardcoded per-category `if`/`switch`: every category the rail shows,
 * and everything inside it, comes from `groupSettings()`, which in turn
 * comes from whatever `*.setting.tsx` files exist across the codebase.
 *
 * The list of setting module specifiers is fetched from
 * `/api/settings/registry` (a Route Handler — see that file for why the
 * filesystem walk can't happen directly in this Client Component page).
 *
 * The URL `?tab=` carries the active category, exactly like wacrm's
 * `resolveSection()` — deep-linkable, and it's what `global-search`'s
 * `/admin/settings?tab=appearance`-style links already rely on.
 */
export function SettingsShell() {
  return (
    <Suspense fallback={<DashboardSkeleton pathname="/admin/settings" />}>
      <SettingsShellInner />
    </Suspense>
  )
}

function SettingsShellInner() {
  const { navigate } = useDashboardNavigation()
  const searchParams = useSearchParams()
  const { role, loading: roleLoading } = useBusinessRole()
  const { canEdit } = useModuleAccess('settings')

  const [specifiers, setSpecifiers] = useState<string[] | null>(null)
  useEffect(() => {
    let cancelled = false
    fetch('/api/settings/registry', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { specifiers: [] }))
      .then((data) => {
        if (!cancelled) setSpecifiers(data.specifiers || [])
      })
      .catch(() => {
        if (!cancelled) setSpecifiers([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  const { settings, loading: settingsLoading, errors } = useSettingsRegistry(specifiers ?? [])

  const groups = useMemo(() => groupSettings(settings, role), [settings, role])
  const allCategories = useMemo(() => groups.flatMap((g) => g.categories), [groups])

  const requested = searchParams.get('tab')
  const active =
    requested && (requested === 'overview' || allCategories.some((c) => c.category.id === requested))
      ? requested
      : 'overview'

  const go = (next: string) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', next)
    navigate(`/admin/settings?${params.toString()}`, { replace: true, scroll: false })
  }

  if (specifiers === null || settingsLoading || roleLoading) return <DashboardSkeleton pathname="/admin/settings" />

  const activeGroup = allCategories.find((c) => c.category.id === active) || null

  return (
    <div>
      {errors.length > 0 ? (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {errors.length} setting{errors.length === 1 ? '' : 's'} failed to load:{' '}
          {errors.map((e) => e.specifier).join(', ')}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
        <SettingsRail groups={groups} active={active} onSelect={go} />
        <div className="min-w-0">
          {active === 'overview' || !activeGroup ? (
            <SettingsOverview groups={groups} onSelect={go} />
          ) : (
            <fieldset disabled={!canEdit} className="contents">
              <CategoryPanel group={activeGroup} />
            </fieldset>
          )}
        </div>
      </div>
    </div>
  )
}
