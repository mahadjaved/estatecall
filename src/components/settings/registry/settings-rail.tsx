'use client'

import { cn } from '@/lib/utils'
import type { RailGroup } from '@/lib/settings-registry'

/**
 * Left rail — grouped, matching wacrm's `SettingsRail` layout: a vertical
 * column on desktop, a horizontal scroller on narrow screens. Renders
 * purely from the `RailGroup[]` the registry produced; it has no
 * knowledge of any specific category or setting.
 */
export function SettingsRail({
  groups,
  active,
  onSelect,
}: {
  groups: RailGroup[]
  active: string
  onSelect: (categoryId: string) => void
}) {
  return (
    <nav
      aria-label="Settings sections"
      className={cn(
        'flex gap-1 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        'border-b',
        'lg:sticky lg:top-0 lg:flex-col lg:overflow-visible lg:border-b-0 lg:pb-0'
      )}
    >
      <button
        type="button"
        onClick={() => onSelect('overview')}
        aria-current={active === 'overview' ? 'page' : undefined}
        className={cn(
          'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors lg:w-full',
          active === 'overview'
            ? 'bg-primary/10 text-primary'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
        )}
      >
        Overview
      </button>

      {groups.map((group) => (
        <div key={group.id} className="flex shrink-0 gap-1 lg:flex-col lg:gap-0.5">
          {group.label ? (
            <div className="hidden px-3 pt-3.5 pb-1.5 text-[11px] font-semibold tracking-[0.09em] text-muted-foreground uppercase lg:block">
              {group.label}
            </div>
          ) : null}
          {group.categories.map(({ category }) => {
            const Icon = category.icon
            const isActive = category.id === active
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => onSelect(category.id)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors lg:w-full',
                  isActive
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="flex-1">{category.label}</span>
              </button>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
