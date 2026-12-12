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
import { ChevronRight, MoreHorizontal } from 'lucide-react'
import { format } from 'date-fns'

import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { selectColumn, SortableHeader, titleCase } from '@/components/ui/data-table-columns'
import { EditableCell, type EditableFieldType } from './editable-cell'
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
  version?: number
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

export interface CustomField {
  id: string
  name: string
  field_type: EditableFieldType
  options: string[]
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

export interface ColumnActions {
  canEdit: boolean
  onStatusChange: (lead: Lead, status: string) => void
  onDelete: (lead: Lead) => void
  onViewDetails: (lead: Lead) => void
  /** Inline edit of a built-in column. Resolves false to roll the cell back. */
  onFieldChange?: (lead: Lead, field: 'name' | 'email' | 'phone', value: string | null) => Promise<boolean>
  /** Field catalogue — one editable column is appended per entry. */
  customFields?: CustomField[]
  /** `${leadId}:${fieldId}` → stored value. */
  customValues?: Record<string, string | null>
  onCustomValueChange?: (lead: Lead, field: CustomField, value: string | null) => Promise<boolean>
}

export function createColumns({
  canEdit,
  onStatusChange,
  onDelete,
  onViewDetails,
  onFieldChange,
  customFields = [],
  customValues = {},
  onCustomValueChange,
}: ColumnActions): ColumnDef<Lead>[] {
  return [
    selectColumn<Lead>((lead) => lead.name),
    {
      accessorKey: 'name',
      header: ({ column }) => (
        <SortableHeader
          label="Name"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => (
        <EditableCell
          value={row.original.name}
          type="text"
          // A client with no name is not useful, so the name cell refuses to
          // clear rather than silently writing an empty record.
          allowEmpty={false}
          className="font-medium"
          disabled={!canEdit || !onFieldChange}
          onCommit={async (next) =>
            onFieldChange ? onFieldChange(row.original, 'name', next) : false
          }
        />
      ),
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
        <EditableCell
          value={row.original.email}
          type="email"
          disabled={!canEdit || !onFieldChange}
          onCommit={async (next) =>
            onFieldChange ? onFieldChange(row.original, 'email', next) : false
          }
        />
      ),
    },
    {
      accessorKey: 'phone',
      header: 'Phone',
      cell: ({ row }) => (
        <EditableCell
          value={row.original.phone}
          type="tel"
          disabled={!canEdit || !onFieldChange}
          onCommit={async (next) =>
            onFieldChange ? onFieldChange(row.original, 'phone', next) : false
          }
        />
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
    // One column per custom field. Ids are prefixed so a field named e.g.
    // "status" cannot collide with a built-in column id.
    ...customFields.map<ColumnDef<Lead>>((field) => ({
      id: `cf_${field.id}`,
      accessorFn: (row) => customValues[`${row.id}:${field.id}`] ?? '',
      header: field.name,
      enableSorting: true,
      cell: ({ row }) => (
        <EditableCell
          value={customValues[`${row.original.id}:${field.id}`] ?? null}
          type={field.field_type}
          options={field.options}
          disabled={!canEdit || !onCustomValueChange}
          onCommit={async (next) =>
            onCustomValueChange ? onCustomValueChange(row.original, field, next) : false
          }
        />
      ),
    })),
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
