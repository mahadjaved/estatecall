'use client'

/**
 * The "Add step" picker, grouped by node category.
 *
 * Ported from the add-menu portion of wacrm's `flow-builder.tsx` /
 * `flow-canvas.tsx` and hoisted into its own component because both
 * views render it — wacrm duplicated the markup in each, which is how
 * their two menus drifted apart.
 */

import { useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'

import { groupNodeTypesByCategory, NODE_META } from '@/lib/flows/node-meta'
import { FLOW_NODE_TYPES, type FlowNodeType } from '@/lib/flows/types'
import { cn } from '@/lib/utils'

export function AddNodeMenu({
  onSelect,
  label = 'Add step',
  align = 'right',
}: {
  onSelect: (type: FlowNodeType) => void
  label?: string
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // 'start' is excluded: a flow's entry point is whichever node the
  // entry picker designates, so a second start node would be a
  // permanently unreachable no-op.
  const groups = groupNodeTypesByCategory(FLOW_NODE_TYPES.filter((t) => t !== 'start'))

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="btn-primary h-9 px-3 text-xs"
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        {label}
      </button>

      {open && (
        <div
          className={cn(
            'card-raised absolute z-50 mt-2 max-h-[420px] w-72 overflow-y-auto p-1.5',
            align === 'right' ? 'right-0' : 'left-0'
          )}
        >
          {groups.map((group) => (
            <div key={group.id} className="mb-1 last:mb-0">
              <p className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {group.label}
              </p>
              {group.types.map((type) => {
                const meta = NODE_META[type]
                const Icon = meta.icon
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      onSelect(type)
                      setOpen(false)
                    }}
                    className="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted"
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                        meta.tint
                      )}
                    >
                      <Icon className={cn('h-3.5 w-3.5', meta.color)} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{meta.label}</span>
                      <span className="block text-xs text-muted-foreground">{meta.blurb}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
