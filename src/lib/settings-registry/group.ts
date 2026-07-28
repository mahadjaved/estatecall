import type { BusinessRole } from '@/lib/business/access'
import { hasMinRole } from '@/lib/business/access'
import { GROUP_ORDER } from './categories'
import type { LoadedSetting, SettingCategory } from './types'

export interface CategoryGroup {
  category: SettingCategory
  settings: LoadedSetting[]
}

export interface RailGroup {
  id: string
  label: string | null
  categories: CategoryGroup[]
}

/**
 * Derive the category list, per-category setting order, and rail grouping
 * purely from whatever settings loaded. This is the "no hardcoded
 * switch/if-chain" piece: nothing here enumerates setting keys or category
 * ids — it only reads the `category`/`order` metadata every setting
 * carries and groups/sorts by it.
 *
 * A category that no setting currently declares simply never appears —
 * there is nothing to pre-declare and nothing to clean up when the last
 * setting in a category is removed.
 */
export function groupSettings(
  settings: LoadedSetting[],
  role: BusinessRole | null
): RailGroup[] {
  const visible = settings.filter((s) => !s.minRole || hasMinRole(role, s.minRole))

  const byCategory = new Map<string, CategoryGroup>()
  for (const setting of visible) {
    const existing = byCategory.get(setting.category.id)
    if (existing) {
      existing.settings.push(setting)
    } else {
      byCategory.set(setting.category.id, { category: setting.category, settings: [setting] })
    }
  }

  for (const group of byCategory.values()) {
    group.settings.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.key.localeCompare(b.key))
  }

  const categories = Array.from(byCategory.values())

  const byGroupId = new Map<string, CategoryGroup[]>()
  for (const cg of categories) {
    const groupId = cg.category.group
    const arr = byGroupId.get(groupId)
    if (arr) arr.push(cg)
    else byGroupId.set(groupId, [cg])
  }

  for (const arr of byGroupId.values()) {
    arr.sort(
      (a, b) =>
        (a.category.order ?? Infinity) - (b.category.order ?? Infinity) ||
        a.category.label.localeCompare(b.category.label)
    )
  }

  const knownGroupIds = new Set(GROUP_ORDER.map((g) => g.id))
  const railGroups: RailGroup[] = GROUP_ORDER.filter((g) => byGroupId.has(g.id)).map((g) => ({
    id: g.id,
    label: g.label,
    categories: byGroupId.get(g.id) || [],
  }))

  // Any group id a setting declared that isn't one of the known
  // (top/account/workspace) groups still renders — its own section,
  // titled with the raw id, appended after the known ones. This is what
  // makes a brand-new category *and* a brand-new group appear with zero
  // edits to this file.
  const extraGroupIds = Array.from(byGroupId.keys())
    .filter((id) => !knownGroupIds.has(id))
    .sort()
  for (const id of extraGroupIds) {
    railGroups.push({ id, label: capitalize(id), categories: byGroupId.get(id) || [] })
  }

  return railGroups
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
