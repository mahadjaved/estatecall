'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import type { DateRange } from 'react-day-picker'
import { User, Bot, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { cn } from '@/lib/utils'
import { addToast } from '@/lib/toast-store'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DateRangePicker } from '@/components/ui/date-range-picker'
import { DataTable, type BulkAction } from '@/components/ui/data-table'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { createColumns, type ChatLog } from './columns'

/**
 * Upper bound on rows pulled into the browser.
 *
 * The table paginates client-side so sorting and search span the whole set
 * rather than just the visible page. This cap keeps that from turning into an
 * unbounded fetch on a busy workspace.
 */
const MAX_ROWS = 500

export default function LogsPage() {
  const confirm = useConfirm()
  const { canEdit } = useModuleAccess('logs')
  const [logs, setLogs] = useState<ChatLog[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedLog, setSelectedLog] = useState<ChatLog | null>(null)
  const [dateRange, setDateRange] = useState<DateRange | undefined>()

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')
    if (!business) {
      setLoading(false)
      return
    }

    let query = supabase
      .from('chat_logs')
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(MAX_ROWS)

    // Dates stay server-side: they narrow the fetch, unlike search and sort
    // which the table handles across everything already loaded. Both bounds
    // are built from the viewer's local day so a range reads as the days they
    // picked, not UTC days.
    if (dateRange?.from) {
      const start = new Date(dateRange.from)
      start.setHours(0, 0, 0, 0)
      query = query.gte('created_at', start.toISOString())
    }
    if (dateRange?.to) {
      const end = new Date(dateRange.to)
      end.setHours(23, 59, 59, 999)
      query = query.lte('created_at', end.toISOString())
    }

    const { data } = await query
    setLogs(data || [])
    setLoading(false)
  }, [dateRange])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  const deleteLog = useCallback(async (log: ChatLog) => {
    if (!canEdit) return
    const ok = await confirm({
      title: 'Delete this log?',
      description: 'The conversation transcript will be permanently removed.',
      confirmLabel: 'Delete log',
      destructive: true,
    })
    if (!ok) return
    const supabase = createClient()
    const { error } = await supabase.from('chat_logs').delete().eq('id', log.id)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setLogs((current) => current.filter((item) => item.id !== log.id))
    addToast({ title: 'Log deleted', type: 'success', variant: 'compact' })
  }, [canEdit, confirm])

  const bulkDelete = useCallback(async (rows: ChatLog[]) => {
    if (!canEdit || rows.length === 0) return
    const label = rows.length === 1 ? '1 log' : `${rows.length} logs`
    const ok = await confirm({
      title: `Delete ${label}?`,
      description: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    const ids = rows.map((row) => row.id)
    const supabase = createClient()
    const { error } = await supabase.from('chat_logs').delete().in('id', ids)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setLogs((current) => current.filter((item) => !ids.includes(item.id)))
    addToast({ title: `Deleted ${label}`, type: 'success', variant: 'compact' })
  }, [canEdit, confirm])

  const bulkActions = useMemo<BulkAction<ChatLog>[]>(() => {
    if (!canEdit) return []
    return [
      {
        id: 'delete',
        label: 'Delete selected',
        icon: Trash2,
        destructive: true,
        onSelect: bulkDelete,
      },
    ]
  }, [canEdit, bulkDelete])

  const columns = useMemo(
    () => createColumns({ canEdit, onView: setSelectedLog, onDelete: deleteLog }),
    [canEdit, deleteLog]
  )

  const dateFilters = (
    <DateRangePicker value={dateRange} onChange={setDateRange} placeholder="Any date" />
  )

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Interaction Logs</h1>
        <p className="text-muted-foreground">
          History of all AI-driven customer conversations.
        </p>
      </div>

      <DataTable
        columns={columns}
        data={logs}
        loading={loading}
        searchKeys={['visitor_name', 'visitor_email', 'session_id']}
        searchPlaceholder="Search visitor, email, or session…"
        columnLabels={{
          visitor_name: 'Visitor',
          visitor_email: 'Email',
          messages: 'Messages',
          session_id: 'Session',
          created_at: 'Date',
        }}
        bulkActions={bulkActions}
        toolbarExtra={dateFilters}
        getRowId={(log) => log.id}
        emptyMessage="No logs found for this period."
      />

      <Dialog open={Boolean(selectedLog)} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Conversation</DialogTitle>
            {selectedLog && (
              <p className="text-sm text-muted-foreground">
                Session {selectedLog.session_id} ·{' '}
                {format(new Date(selectedLog.created_at), 'MMMM d, yyyy h:mm a')}
              </p>
            )}
          </DialogHeader>
          <div className="flex-1 space-y-4 overflow-y-auto rounded-md bg-muted/30 p-4">
            {selectedLog?.messages?.length ? (
              selectedLog.messages.map((message, index) => (
                <div
                  key={index}
                  className={cn(
                    'flex items-start gap-3',
                    message.role === 'user' && 'flex-row-reverse'
                  )}
                >
                  <div
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-full border',
                      message.role === 'model'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background text-muted-foreground'
                    )}
                  >
                    {message.role === 'model' ? (
                      <Bot className="size-4" />
                    ) : (
                      <User className="size-4" />
                    )}
                  </div>
                  <div
                    className={cn(
                      'max-w-[80%] rounded-lg border bg-background p-3 text-sm leading-relaxed',
                      message.role === 'user' && 'bg-accent'
                    )}
                  >
                    {message.parts}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No messages in this conversation.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
