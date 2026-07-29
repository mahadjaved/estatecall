'use client'

import { useState } from 'react'
import { ChevronDown, Eye, Pencil, Power } from 'lucide-react'
import {
  PERMISSION_DEFINITIONS,
  type PermissionAccess,
  type PermissionKey,
  type PermissionSet,
} from '@/lib/permissions'
import { cn } from '@/lib/utils'

export function PermissionGrid({
  value,
  onChange,
  disabled = false,
}: {
  value: PermissionSet
  onChange: (next: PermissionSet) => void
  disabled?: boolean
}) {
  const [expanded, setExpanded] = useState<Set<PermissionKey>>(new Set())

  const set = (key: PermissionKey, access: PermissionAccess) => {
    if (disabled) return
    onChange({ ...value, [key]: access })
    setExpanded((previous) => {
      const next = new Set(previous)
      if (access === 'none') next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleExpanded = (key: PermissionKey, enabled: boolean) => {
    if (disabled) return
    if (!enabled) {
      set(key, 'view')
      return
    }
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {PERMISSION_DEFINITIONS.map((definition) => {
        const access = value[definition.key]
        const enabled = access !== 'none'
        const Icon = definition.icon
        const isExpanded = enabled && expanded.has(definition.key)
        return (
          <div
            key={definition.key}
            className={cn(
              'rounded-xl border transition-colors',
              enabled ? 'border-primary/30 bg-primary/[0.03]' : 'bg-muted/10'
            )}
          >
            <div className="flex items-center gap-3 p-3">
              <button
                type="button"
                disabled={disabled}
                onClick={() => set(definition.key, enabled ? 'none' : 'view')}
                className={cn(
                  'relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50',
                  enabled ? 'bg-primary' : 'bg-muted-foreground/25'
                )}
                role="switch"
                aria-checked={enabled}
                aria-label={`${enabled ? 'Disable' : 'Enable'} ${definition.label}`}
              >
                <span
                  className={cn(
                    'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform',
                    enabled ? 'translate-x-[22px]' : 'translate-x-0.5'
                  )}
                />
              </button>

              <button
                type="button"
                disabled={disabled}
                onClick={() => toggleExpanded(definition.key, enabled)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{definition.label}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{definition.description}</span>
                </span>
                <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', isExpanded && 'rotate-180')} />
              </button>
            </div>

            {isExpanded ? (
              <div className="grid grid-cols-2 gap-2 border-t p-2">
                <AccessChoice
                  active={access === 'view'}
                  icon={Eye}
                  label="View only"
                  description="Can see this page, but cannot make changes."
                  onClick={() => set(definition.key, 'view')}
                  disabled={disabled}
                />
                <AccessChoice
                  active={access === 'full'}
                  icon={Pencil}
                  label="Full Access"
                  description="Can view and perform page actions."
                  onClick={() => set(definition.key, 'full')}
                  disabled={disabled}
                />
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function AccessChoice({
  active,
  icon: Icon,
  label,
  description,
  onClick,
  disabled,
}: {
  active: boolean
  icon: typeof Eye | typeof Power
  label: string
  description: string
  onClick: () => void
  disabled: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'rounded-lg border p-2.5 text-left transition-colors disabled:opacity-50',
        active ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-muted/50'
      )}
    >
      <span className="flex items-center gap-1.5 text-xs font-semibold">
        <Icon className="h-3.5 w-3.5" /> {label}
      </span>
      <span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{description}</span>
    </button>
  )
}
