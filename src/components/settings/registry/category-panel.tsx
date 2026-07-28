'use client'

import { SettingsPanelHead } from './settings-panel-head'
import type { CategoryGroup } from '@/lib/settings-registry'

/**
 * Renders one category: its header, then every registered setting inside
 * it in `order`. This is the piece that keeps the page free of a
 * hardcoded switch/if-chain — it has no idea what a "tag manager" or a
 * "currency picker" is, it just renders whatever `groupSettings()` handed
 * it for this category id.
 */
export function CategoryPanel({ group }: { group: CategoryGroup }) {
  return (
    <section className="max-w-3xl animate-in fade-in-50 space-y-6 duration-200">
      <SettingsPanelHead title={group.category.label} />
      <div className="space-y-6">
        {group.settings.map((setting) => (
          <setting.Component key={setting.key} />
        ))}
      </div>
    </section>
  )
}
