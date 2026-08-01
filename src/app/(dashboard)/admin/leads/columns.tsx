'use client'

/**
 * Column definitions for the Clients data table.
 *
 * Kept separate from the table component per the shadcn Data Table guide:
 * columns describe *what* is shown and how it sorts/filters, the table
 * component handles rendering.
 *
 * Row-level callbacks (status change, delete, assignment) are injected via
 * `createColumns` rather than imported, so the column file stays free of data
 * fetching and the page keeps ownership of mutations.
 */

import type { ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown, ChevronRight, MoreHorizontal } from 'lucide-react'
import { format } from 'date-fns'

import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export interface Lead {
  id: string
  name: string
  email: string | null
  phone: string | null
  source: string | null
  status: string
  notes: string | null
  assigned_to?: string | null
  created_at: string
}

/** Selectable lead statuses, excluding the "all" filter pseudo-status. */
export const LEAD_STATUSES = [
  'new',
  'active',
  'contacted',
  'qualified',
  'converted',
  'lost',
] as const

/**
 * Status styling.
 *
 * `secondary` / `outline` variants rather than hand-mixed colour classes, so
 * the badges follow the theme (including monochrome) instead of hard-coding
 * emerald/amber/indigo that ignore the accent system.
 */
const statusVariant: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  new: 'secondary',
  active: 'secondary',
  contacted: 'outline',
  qualified: 'outline',
  converted: 'default',
  lost: 'destructive',
}

function titleCase(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

/** Sortable header button — the pattern from the shadcn guide. */
function SortableHeader({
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

export interface ColumnActions {
  canEdit: boolean
  onStatusChange: (lead: Lead, status: string) => void
  onDelete: (lead: Lead) => void
  onViewDetails: (lead: Lead) => void
}

export function createColumns({
  canEdit,
  onStatusChange,
  onDelete,
  onViewDetails,
}: ColumnActions): ColumnDef<Lead>[] {
  return [
    {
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
          aria-label={`Select ${row.original.name}`}
          className="translate-y-[2px]"
          // Stops the row's expand handler firing when ticking the box.
          onClick={(event) => event.stopPropagation()}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
    {
      accessorKey: 'name',
      header: ({ column }) => (
        <SortableHeader
          label="Name"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
    },
    {
      accessorKey: 'email',
      header: ({ column }) => (
        <SortableHeader
          label="Email"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.email || '—'}</span>
      ),
    },
    {
      accessorKey: 'phone',
      header: 'Phone',
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.phone || '—'}</span>
      ),
    },
    {
      accessorKey: 'source',
      header: 'Source',
      cell: ({ row }) =>
        row.original.source ? (
          <span className="text-muted-foreground">{titleCase(row.original.source)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <Badge variant={statusVariant[row.original.status] ?? 'secondary'}>
          {titleCase(row.original.status)}
        </Badge>
      ),
      // Matches the toolbar's status filter, which sets a single value.
      filterFn: (row, id, value) => value === 'all' || row.getValue(id) === value,
    },
    {
      accessorKey: 'created_at',
      header: ({ column }) => (
        <SortableHeader
          label="Added"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground">
          {format(new Date(row.original.created_at), 'MMM d, yyyy')}
        </span>
      ),
    },
    {
      id: 'actions',
      enableHiding: false,
      cell: ({ row }) => {
        const lead = row.original
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={`Toggle details for ${lead.name}`}
              onClick={(event) => {
                event.stopPropagation()
                onViewDetails(lead)
              }}
            >
              <ChevronRight
                className={cn(
                  'size-4 transition-transform',
                  row.getIsExpanded() && 'rotate-90'
                )}
              />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  onClick={(event) => event.stopPropagation()}
                >
                  <span className="sr-only">Open menu</span>
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => onViewDetails(lead)}>
                  View details
                </DropdownMenuItem>
                {lead.email && (
                  <DropdownMenuItem
                    onClick={() => navigator.clipboard.writeText(lead.email as string)}
                  >
                    Copy email
                  </DropdownMenuItem>
                )}
                {lead.phone && (
                  <DropdownMenuItem
                    onClick={() => navigator.clipboard.writeText(lead.phone as string)}
                  >
                    Copy phone
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>Set status</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {LEAD_STATUSES.map((status) => (
                          <DropdownMenuItem
                            key={status}
                            disabled={status === lead.status}
                            onClick={() => onStatusChange(lead, status)}
                          >
                            {titleCase(status)}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => onDelete(lead)}
                      className="text-destructive focus:text-destructive"
                    >
                      Delete client
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )
      },
    },
  ]
}
