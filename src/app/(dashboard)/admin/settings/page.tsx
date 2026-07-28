'use client'

/**
 * Settings — categorized, registry-driven.
 *
 * This file contains **zero** per-setting logic. It doesn't discover
 * anything itself, define any categories, or enumerate any controls —
 * `<SettingsShell>` fetches the list of `*.setting.tsx` module specifiers
 * from `/api/settings/registry` (a filesystem walk under `src/`, done
 * server-side in that route handler), loads each one, groups them by
 * category, and renders the rail + panels. Adding a new setting anywhere
 * in the codebase never requires touching this file.
 */

import { SettingsShell } from '@/components/settings/registry/settings-shell'

export default function SettingsPage() {
  return (
    <div className="pb-28">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Everything in one place — your account and your workspace. Pick a section to manage it.
        </p>
      </div>

      <div className="mt-6 mb-8">
        <SettingsShell />
      </div>
    </div>
  )
}
