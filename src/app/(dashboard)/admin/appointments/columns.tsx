'use client'

/**
 * Column definitions for the Appointments data table.
 *
 * Row callbacks are injected via `createColumns` so this file stays free of
 * data fetching, matching the Clients table.
 */

import type { ColumnDef } from '@tanstack/react-table'
import { CalendarClock, ChevronRight, MoreHorizontal } from 'lucide-react'
import { format } from 'date-fns'

import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { selectColumn, SortableHeader, titleCase } from '@/components/ui/data-table-columns'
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

export interface Appointment {
  id: string
  lead_name: string
  lead_email: string | null
  lead_phone: string | null
  scheduled_at: string
  status: string
  notes: string | null
  assigned_to?: string | null
}

export const APPOINTMENT_STATUSES = [
  'pending',
  'scheduled',
  'confirmed',
  'completed',
  'cancelled',
] as const

/**
 * Badge variants rather than hand-mixed colour classes, so statuses follow the
 * theme (including monochrome) instead of hard-coding indigo/emerald/amber.
 */
const statusVariant: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  pending: 'secondary',
  scheduled: 'secondary',
  confirmed: 'default',
  completed: 'outline',
  cancelled: 'destructive',
}

export interface ColumnActions {
  canEdit: boolean
  onStatusChange: (appointment: Appointment, status: string) => void
  onDelete: (appointment: Appointment) => void
  onViewDetails: (appointment: Appointment) => void
  onReschedule: (appointment: Appointment) => void
}

export function createColumns({
  canEdit,
  onStatusChange,
  onDelete,
  onViewDetails,
  onReschedule,
}: ColumnActions): ColumnDef<Appointment>[] {
  return [
    selectColumn<Appointment>((appointment) => appointment.lead_name),
    {
      accessorKey: 'lead_name',
      header: ({ column }) => (
        <SortableHeader
          label="Lead"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => <span className="font-medium">{row.original.lead_name}</span>,
    },
    {
      accessorKey: 'lead_email',
      header: 'Email',
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.lead_email || '—'}</span>
      ),
    },
    {
      accessorKey: 'lead_phone',
      header: 'Phone',
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.lead_phone || '—'}</span>
      ),
    },
    {
      accessorKey: 'scheduled_at',
      header: ({ column }) => (
        <SortableHeader
          label="Date & time"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground">
          {format(new Date(row.original.scheduled_at), 'MMM d, yyyy h:mm a')}
        </span>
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
      filterFn: (row, id, value) => value === 'all' || row.getValue(id) === value,
    },
    {
      id: 'actions',
      enableHiding: false,
      cell: ({ row }) => {
        const appointment = row.original
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={`Toggle details for ${appointment.lead_name}`}
              onClick={(event) => {
                event.stopPropagation()
                onViewDetails(appointment)
              }}
            >
              <ChevronRight
                className={cn('size-4 transition-transform', row.getIsExpanded() && 'rotate-90')}
              />
            </Button>

            {canEdit && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={`Reschedule appointment with ${appointment.lead_name}`}
                onClick={(event) => {
                  event.stopPropagation()
                  onReschedule(appointment)
                }}
              >
                <CalendarClock className="size-4" />
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8">
                  <span className="sr-only">Open menu</span>
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => onViewDetails(appointment)}>
                  View details
                </DropdownMenuItem>
                {appointment.lead_email && (
                  <DropdownMenuItem
                    onClick={() =>
                      navigator.clipboard.writeText(appointment.lead_email as string)
                    }
                  >
                    Copy email
                  </DropdownMenuItem>
                )}
                {appointment.lead_phone && (
                  <DropdownMenuItem
                    onClick={() =>
                      navigator.clipboard.writeText(appointment.lead_phone as string)
                    }
                  >
                    Copy phone
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => onReschedule(appointment)}>
                      <CalendarClock className="size-4" />
                      Reschedule…
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>Set status</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {APPOINTMENT_STATUSES.map((status) => (
                          <DropdownMenuItem
                            key={status}
                            disabled={status === appointment.status}
                            onClick={() => onStatusChange(appointment, status)}
                          >
                            {titleCase(status)}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => onDelete(appointment)}
                      className="text-destructive focus:text-destructive"
                    >
                      Delete appointment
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
