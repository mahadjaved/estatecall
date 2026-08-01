'use client'

/**
 * Column building blocks shared by the Clients, Appointments and Logs tables,
 * so a selection checkbox or a sortable header looks and behaves the same on
 * every page.
 */

import type { ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

/** Leading checkbox column with a select-all in the header. */
export function selectColumn<TData>(
  describe: (row: TData) => string
): ColumnDef<TData> {
  return {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() ||
          (table.getIsSomePageRowsSelected() && 'indeterminate')
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Select all"
        className="translate-y-[2px]"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label={`Select ${describe(row.original)}`}
        className="translate-y-[2px]"
        onClick={(event) => event.stopPropagation()}
      />
    ),
    enableSorting: false,
    enableHiding: false,
  }
}

/** Sortable header button — the pattern from the shadcn Data Table guide. */
export function SortableHeader({
  label,
  sorted,
  onToggle,
}: {
  label: string
  sorted: false | 'asc' | 'desc'
  onToggle: () => void
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onToggle}
      className="-ml-3 h-8 data-[state=open]:bg-accent"
    >
      {label}
      <ArrowUpDown className={cn('ml-2 h-3.5 w-3.5', sorted ? 'opacity-100' : 'opacity-50')} />
    </Button>
  )
}

export function titleCase(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1)
}
