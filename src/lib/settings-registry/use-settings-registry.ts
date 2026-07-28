'use client'

/**
 * Client-side loader: given the list of setting module specifiers that
 * `discoverSettingModules()` found on the server, dynamically import each
 * one and hand back typed, loaded settings.
 *
 * Kept as a plain hook (not baked into `SettingsShell`) so both the full
 * Settings page and the Overview landing's "N configured" counts can share
 * one load without duplicating the import loop.
 *
 * Why the import happens client-side rather than on the server: Turbopack
 * (and webpack) resolve a template-literal dynamic `import()` as a
 * "context module" scoped to the containing directory. Doing that resolve
 * inside a Server Component and then serializing the *values* pulled out
 * of a `'use client'` module across the server/client boundary hits
 * Next's RSC module-reference wrapping (a plain object literal exported
 * next to a client default export can come back as an opaque reference,
 * not the object) — confirmed by hand before writing this file. Passing
 * the plain string specifiers to the client and importing them there
 * sidesteps that entirely: every `.setting.tsx` module is loaded in the
 * same environment (the client) as the component it exports, so both the
 * metadata and the component come back exactly as written.
 */

import { useEffect, useState } from 'react'
import type { LoadedSetting, SettingModule } from './types'

export interface UseSettingsRegistryResult {
  settings: LoadedSetting[]
  loading: boolean
  /** Specifiers that failed to import — surfaced so a broken registration
   *  fails loudly in dev instead of silently vanishing from the page. */
  errors: { specifier: string; message: string }[]
}

export function useSettingsRegistry(specifiers: string[]): UseSettingsRegistryResult {
  const [state, setState] = useState<UseSettingsRegistryResult>({
    settings: [],
    loading: true,
    errors: [],
  })

  useEffect(() => {
    let cancelled = false

    async function loadAll() {
      const errors: { specifier: string; message: string }[] = []
      const results = await Promise.all(
        specifiers.map(async (specifier) => {
          try {
            const mod: SettingModule = await import(`@/${specifier}.setting`)
            if (!mod.setting || typeof mod.default !== 'function') {
              throw new Error(`missing "setting" export or default component export`)
            }
            return { ...mod.setting, Component: mod.default } as LoadedSetting
          } catch (err) {
            errors.push({
              specifier,
              message: err instanceof Error ? err.message : 'Unknown import error',
            })
            return null
          }
        })
      )

      if (cancelled) return
      setState({
        settings: results.filter((s): s is LoadedSetting => s !== null),
        loading: false,
        errors,
      })
    }

    void loadAll()
    return () => {
      cancelled = true
    }
    // `specifiers` is produced fresh per server render but has stable
    // contents for the lifetime of the page — a length+join comparison
    // would be more precise, but the specifier list only changes when the
    // page itself remounts, so re-running on identity change is fine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specifiers.join('|')])

  return state
}
