'use client'

import { ChevronRight } from 'lucide-react'
import type { RailGroup } from '@/lib/settings-registry'

/**
 * Overview landing — mirrors wacrm's `SettingsOverview`: one tile per
 * category, linking into it. Built purely from the grouped registry
 * output, so a newly-registered category gets a tile automatically.
 */
export function SettingsOverview({
  groups,
  onSelect,
}: {
  groups: RailGroup[]
  onSelect: (categoryId: string) => void
}) {
  const categories = groups.flatMap((g) => g.categories)

  if (categories.length === 0) {
    return <p className="text-sm text-muted-foreground">No settings are registered yet.</p>
  }

  return (
    <section>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {categories.map(({ category, settings }) => {
          const Icon = category.icon
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelect(category.id)}
              className="group flex items-start gap-3.5 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/30 hover:bg-muted/40"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">{category.label}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {settings.length} setting{settings.length === 1 ? '' : 's'}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </button>
          )
        })}
      </div>
    </section>
  )
}
