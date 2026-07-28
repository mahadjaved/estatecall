import type { LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import type { BusinessRole } from '@/lib/business/access'

/**
 * Settings registry — the single source of truth that lets any setting
 * anywhere in the codebase slot itself into the right category with zero
 * edits to a central nav/page file.
 *
 * The mechanism: any file named `*.setting.tsx` anywhere under `src/`
 * exports a `setting` object (this type) plus a default-exported React
 * component. `src/lib/settings-registry/discover.ts` walks the filesystem
 * once (server-side) to find those files; `SettingsShell` (client) loads
 * them and groups by `setting.category.id`. Nothing else has to change —
 * no array to append to, no switch/if-chain to extend.
 *
 * Categories are *not* a separately-declared, pre-registered concept: a
 * setting's `category` field carries the category's full metadata
 * (label/icon/group/order) inline. The shell derives the category list by
 * de-duplicating on `category.id` across every loaded setting. Reusing one
 * of the constants in `categories.ts` keeps wording/icons consistent for
 * the categories ported from wacrm, but nothing requires it — a setting is
 * free to declare a brand-new category inline (id/label/icon/group/order)
 * and it renders automatically, in the right group, with no second file to
 * touch. See `business-profile.setting.tsx` for a worked example of a
 * category that exists *only* because a setting declared it.
 */

/** Which rail group a category sorts into. Extra values are allowed and
 *  rendered in their own section after the known ones, labelled with the
 *  group id — the rail never errors on an unrecognised group. */
export type SettingGroup = 'top' | 'account' | 'workspace' | (string & {})

export interface SettingCategory {
  /** Stable id. Doubles as the `?tab=` value and the de-dupe key. */
  id: string
  label: string
  icon: LucideIcon
  group: SettingGroup
  /** Sort key within the group, lower first. Omit to sort after every
   *  explicitly-ordered category in the same group (still deterministic —
   *  ties break alphabetically by label). */
  order?: number
}

export interface SettingRegistration {
  category: SettingCategory
  /** Stable key within the category — React key + debugging, not routing. */
  key: string
  /** Sort key within the category, lower first. */
  order?: number
  /** Hide the control entirely below this role. Omit to show everyone. */
  minRole?: BusinessRole
}

/** What a `*.setting.tsx` file must export. */
export interface SettingModule {
  setting: SettingRegistration
  default: ComponentType
}

export interface LoadedSetting extends SettingRegistration {
  Component: ComponentType
}
