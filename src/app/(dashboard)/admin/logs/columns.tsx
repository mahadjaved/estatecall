'use client'

/**
 * Column definitions for the Interaction Logs data table.
 */

import type { ColumnDef } from '@tanstack/react-table'
import { MoreHorizontal } from 'lucide-react'
import { format } from 'date-fns'

import { Button } from '@/components/ui/button'
import { selectColumn, SortableHeader } from '@/components/ui/data-table-columns'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export interface ChatLog {
  id: string
  business_id: string
  session_id: string
  visitor_name: string | null
  visitor_email: string | null
  visitor_phone: string | null
  messages: Array<{ role: 'user' | 'model'; parts: string }>
  created_at: string
  updated_at: string
}

export function messageCount(log: ChatLog) {
  return Array.isArray(log.messages) ? log.messages.length : 0
}

export interface ColumnActions {
  canEdit: boolean
  onView: (log: ChatLog) => void
  onDelete: (log: ChatLog) => void
}

export function createColumns({
  canEdit,
  onView,
  onDelete,
}: ColumnActions): ColumnDef<ChatLog>[] {
  return [
    selectColumn<ChatLog>((log) => log.visitor_name || 'Anonymous visitor'),
    {
      accessorKey: 'visitor_name',
      header: ({ column }) => (
        <SortableHeader
          label="Visitor"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => (
        <span className="font-medium">{row.original.visitor_name || 'Anonymous visitor'}</span>
      ),
    },
    {
      accessorKey: 'visitor_email',
      header: 'Email',
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.visitor_email || '—'}</span>
      ),
    },
    {
      id: 'messages',
      // Sorting by exchange count needs a numeric accessor, not the array.
      accessorFn: (row) => messageCount(row),
      header: ({ column }) => (
        <SortableHeader
          label="Messages"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground">{messageCount(row.original)}</span>
      ),
    },
    {
      accessorKey: 'session_id',
      header: 'Session',
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.session_id.slice(0, 12)}…</span>
      ),
    },
    {
      accessorKey: 'created_at',
      header: ({ column }) => (
        <SortableHeader
          label="Date"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === 'asc')}
        />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground">
          {format(new Date(row.original.created_at), 'MMM d, yyyy h:mm a')}
        </span>
      ),
    },
    {
      id: 'actions',
      enableHiding: false,
      cell: ({ row }) => {
        const log = row.original
        return (
          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => onView(log)}>
              View
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8">
                  <span className="sr-only">Open menu</span>
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => onView(log)}>View transcript</DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => navigator.clipboard.writeText(log.session_id)}
                >
                  Copy session ID
                </DropdownMenuItem>
                {log.visitor_email && (
                  <DropdownMenuItem
                    onClick={() => navigator.clipboard.writeText(log.visitor_email as string)}
                  >
                    Copy email
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => onDelete(log)}
                      className="text-destructive focus:text-destructive"
                    >
                      Delete log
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
