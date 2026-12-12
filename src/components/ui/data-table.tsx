'use client'

/**
 * Shared data table — TanStack Table on top of the shadcn <Table /> primitives,
 * following the shadcn Data Table guide.
 *
 * Used by Clients, Appointments and Logs. Anything page-specific (columns,
 * filters, row detail) is injected by the caller so this file stays generic.
 *
 * Features: global search, an optional status filter, column visibility, row
 * selection with bulk actions, sorting, pagination, and an optional expandable
 * detail row.
 */

import * as React from 'react'
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type VisibilityState,
  type Table as TanstackTable,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { ChevronDown, Loader2, MoreHorizontal, Search, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { usePendingActions } from '@/hooks/use-pending-actions'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SelectMenu } from '@/components/ui/select-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

/**
 * One entry in the bulk-actions menu.
 *
 * Either `onSelect` (a direct action) or `submenu` (a nested list, e.g. the
 * set of statuses to apply). Receives the currently selected rows.
 */
export interface BulkAction<TData> {
  id: string
  label: string
  icon?: LucideIcon
  destructive?: boolean
  onSelect?: (rows: TData[]) => void | Promise<void>
  submenu?: Array<{
    id: string
    label: string
    onSelect: (rows: TData[]) => void | Promise<void>
  }>
}

interface DataTableProps<TData> {
  columns: ColumnDef<TData>[]
  data: TData[]
  loading?: boolean
  getRowId: (row: TData) => string
  /** Columns the global search box looks at. */
  searchKeys?: string[]
  searchPlaceholder?: string
  /** Optional single-value filter rendered next to the search box. */
  filterOptions?: { value: string; label: string }[]
  filterValue?: string
  onFilterChange?: (value: string) => void
  filterLabel?: string
  /** Human labels for the column-visibility menu, which otherwise shows ids. */
  columnLabels?: Record<string, string>
  /** Rendered in a full-width row beneath the expanded row. */
  renderSubRow?: (row: TData) => React.ReactNode
  expandedId?: string | null
  /** Shown in the ⋯ menu above the table; enabled once rows are selected. */
  bulkActions?: BulkAction<TData>[]
  emptyMessage?: string
  /** Extra controls rendered at the end of the toolbar. */
  toolbarExtra?: React.ReactNode
}

/**
 * Bulk actions menu.
 *
 * Sits in the toolbar directly above the rows it affects rather than in the
 * page header — the action is about the selection, so it belongs beside it.
 * Always rendered (so it is discoverable) but disabled until something is
 * selected, with the count in the label once it is.
 */
function BulkActionsMenu<TData>({
  actions,
  table,
  getRowId,
}: {
  actions: BulkAction<TData>[]
  table: TanstackTable<TData>
  getRowId: (row: TData) => string
}) {
  const selectedRows = table.getFilteredSelectedRowModel().rows.map((row) => row.original)
  const count = selectedRows.length
  const { actions: pendingActions, run } = usePendingActions()
  const pending = pendingActions.has('bulk')
  const disabled = count === 0 || pending

  const runBulkAction = (handler: (rows: TData[]) => void | Promise<void>) =>
    run('bulk', 'bulk', async () => {
      await handler(selectedRows)
      table.resetRowSelection()
    })

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          disabled={disabled}
          aria-busy={pending}
          aria-label={pending ? 'Applying bulk action…' : count ? `Bulk actions for ${count} selected` : 'Bulk actions'}
          className="relative shrink-0"
        >
          {pending ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <MoreHorizontal className="size-4" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          {count} {count === 1 ? 'row' : 'rows'} selected
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {actions.map((action) => {
          const Icon = action.icon
          if (action.submenu) {
            return (
              <DropdownMenuSub key={action.id}>
                <DropdownMenuSubTrigger>
                  {Icon && <Icon className="mr-2 size-4" />}
                  {action.label}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {action.submenu.map((item) => (
                    <DropdownMenuItem key={item.id} onClick={() => void runBulkAction(item.onSelect)}>
                      {item.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )
          }
          return (
            <DropdownMenuItem
              key={action.id}
              onClick={() => action.onSelect && void runBulkAction(action.onSelect)}
              className={cn(action.destructive && 'text-destructive focus:text-destructive')}
            >
              {Icon && <Icon className="mr-2 size-4" />}
              {action.label}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function DataTable<TData>({
  columns,
  data,
  loading = false,
  getRowId,
  searchKeys = [],
  searchPlaceholder = 'Search…',
  filterOptions,
  filterValue,
  onFilterChange,
  filterLabel = 'Filter',
  columnLabels = {},
  renderSubRow,
  expandedId,
  bulkActions,
  emptyMessage = 'No results.',
  toolbarExtra,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([])
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({})
  const [rowSelection, setRowSelection] = React.useState({})
  const [globalFilter, setGlobalFilter] = React.useState('')

  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => getRowId(row),
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    globalFilterFn: (row, _columnId, filterValue) => {
      const term = String(filterValue).toLowerCase().trim()
      if (!term) return true
      if (searchKeys.length === 0) return true
      return searchKeys.some((key) => {
        const value = row.getValue(key)
        return typeof value === 'string' && value.toLowerCase().includes(term)
      })
    },
    state: { sorting, columnFilters, columnVisibility, rowSelection, globalFilter },
  })

  const visibleColumnCount = table.getVisibleLeafColumns().length

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={globalFilter}
            onChange={(event) => setGlobalFilter(event.target.value)}
            placeholder={searchPlaceholder}
            className="pl-9"
            aria-label={searchPlaceholder}
          />
        </div>

        {toolbarExtra}

        {filterOptions && onFilterChange && (
          <SelectMenu
            className="w-full sm:w-[170px]"
            aria-label={filterLabel}
            value={filterValue ?? 'all'}
            options={filterOptions}
            onChange={onFilterChange}
          />
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="w-full sm:w-auto">
              Columns <ChevronDown className="ml-2 size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {table
              .getAllColumns()
              .filter((column) => column.getCanHide())
              .map((column) => (
                <DropdownMenuCheckboxItem
                  key={column.id}
                  className="capitalize"
                  checked={column.getIsVisible()}
                  onCheckedChange={(value) => column.toggleVisibility(!!value)}
                >
                  {columnLabels[column.id] ?? column.id}
                </DropdownMenuCheckboxItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {bulkActions && bulkActions.length > 0 && (
          <BulkActionsMenu actions={bulkActions} table={table} getRowId={getRowId} />
        )}
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody aria-busy={loading}>
            {loading ? (
              Array.from({ length: 5 }).map((_, index) => (
                <TableRow key={index}>
                  {Array.from({ length: visibleColumnCount }).map((__, cellIndex) => (
                    <TableCell key={cellIndex}>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => {
                const id = getRowId(row.original)
                const expanded = expandedId === id
                return (
                  <React.Fragment key={row.id}>
                    <TableRow data-state={row.getIsSelected() && 'selected'}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                    {expanded && renderSubRow && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={visibleColumnCount} className="bg-muted/30 p-0">
                          {renderSubRow(row.original)}
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                )
              })
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumnCount} className="h-24 text-center">
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          {table.getFilteredSelectedRowModel().rows.length} of{' '}
          {table.getFilteredRowModel().rows.length} row(s) selected.
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  )
}
