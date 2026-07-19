'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ScrollText,
  Search,
  X,
  User,
  Bot,
  MessageCircle,
  Calendar,
  Loader2,
  Eye,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  CalendarDays,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'

interface ChatLog {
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

const PAGE_SIZE = 20

export default function LogsPage() {
  const [logs, setLogs] = useState<ChatLog[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedLog, setSelectedLog] = useState<ChatLog | null>(null)
  const [page, setPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const fetchLogs = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      return
    }

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

    if (!business) {
      setLoading(false)
      return
    }

    const from = (page - 1) * PAGE_SIZE
    const to = from + PAGE_SIZE - 1

    let query = supabase
      .from('chat_logs')
      .select('*', { count: 'exact' })
      .eq('business_id', business.id)
      .order('created_at', { ascending: sortOrder === 'asc' })

    if (search.trim()) {
      query = query.or(`visitor_name.ilike.%${search}%,visitor_email.ilike.%${search}%`)
    }

    if (dateFrom) {
      query = query.gte('created_at', dateFrom)
    }

    if (dateTo) {
      const endDate = dateTo + 'T23:59:59.999Z'
      query = query.lte('created_at', endDate)
    }

    const { data, count } = await query.range(from, to)

    let filteredData = data ?? []

    if (search.trim()) {
      const queryLower = search.toLowerCase()
      const matchesNameOrEmail = (log: ChatLog) => {
        const nameMatch = log.visitor_name?.toLowerCase().includes(queryLower) ?? false
        const emailMatch = log.visitor_email?.toLowerCase().includes(queryLower) ?? false
        return nameMatch || emailMatch
      }
      const matchesMessage = (log: ChatLog) => {
        if (!Array.isArray(log.messages)) return false
        return log.messages.some((msg) => msg.parts?.toLowerCase().includes(queryLower))
      }
      filteredData = filteredData.filter((log: ChatLog) => matchesNameOrEmail(log) || matchesMessage(log))
    }

    setLogs(filteredData)
    setTotalCount(count ?? 0)
    setLoading(false)
  }, [page, search, sortOrder, dateFrom, dateTo])

  useEffect(() => {
    fetchLogs()
  }, [fetchLogs])

  useEffect(() => {
    setPage(1)
  }, [search, sortOrder, dateFrom, dateTo])

  const totalPages = Math.ceil(totalCount / PAGE_SIZE)

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Chat Logs</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>View all AI chatbot conversations</p>
        </div>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-4)' }} />
          <input
            type="text"
            placeholder="Search by name, email, or message content..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input-field pl-9 pr-9"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-[var(--bg-raised)]"
            >
              <X className="w-3.5 h-3.5" style={{ color: 'var(--text-3)' }} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4" style={{ color: 'var(--text-4)' }} />
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="input-field"
            placeholder="From"
          />
        </div>
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4" style={{ color: 'var(--text-4)' }} />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="input-field"
            placeholder="To"
          />
        </div>
        <button
          onClick={() => setSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
          className="input-field flex items-center gap-2 cursor-pointer"
        >
          <ArrowUpDown className="w-4 h-4" style={{ color: 'var(--text-4)' }} />
          <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>
            {sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}
          </span>
        </button>
      </div>

      <div className="card-surface overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border)' }}>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Visitor</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Session</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Messages</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Date</th>
              <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b last:border-0" style={{ borderColor: 'var(--border)' }}>
                  <td className="px-5 py-3"><div className="w-32 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-24 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-12 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-24 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-16 h-4 rounded shimmer-bg ml-auto" /></td>
                </tr>
              ))
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center">
                  <ScrollText className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No chat logs found</p>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>Conversations will appear here once visitors start chatting</p>
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="border-b last:border-0 hover:bg-[var(--bg-raised)] transition-colors" style={{ borderColor: 'var(--border)' }}>
                  <td className="px-5 py-3">
                    <div>
                      <div className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>
                        {log.visitor_name || 'Anonymous'}
                      </div>
                      {log.visitor_email && (
                        <div className="text-[12px]" style={{ color: 'var(--text-4)' }}>{log.visitor_email}</div>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <span className="text-[12px] font-mono" style={{ color: 'var(--text-3)' }}>
                      {log.session_id.length > 12 ? log.session_id.slice(0, 12) + '...' : log.session_id}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-3)' }}>
                      <MessageCircle className="w-3.5 h-3.5" />
                      {Array.isArray(log.messages) ? log.messages.length : 0}
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-3)' }}>
                      <Calendar className="w-3.5 h-3.5" />
                      {format(new Date(log.created_at), 'MMM d, yyyy')}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      onClick={() => setSelectedLog(log)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-white transition-colors"
                      style={{ background: 'var(--teal-600)' }}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Transcript
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!loading && totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>
            Showing {((page - 1) * PAGE_SIZE) + 1}–{Math.min(page * PAGE_SIZE, totalCount)} of {totalCount}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="p-1.5 rounded-lg border transition-colors disabled:opacity-40"
              style={{ borderColor: 'var(--border)', color: 'var(--text-2)' }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-2)' }}>
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="p-1.5 rounded-lg border transition-colors disabled:opacity-40"
              style={{ borderColor: 'var(--border)', color: 'var(--text-2)' }}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {selectedLog && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 z-40"
              onClick={() => setSelectedLog(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <div
                className="card-raised w-full max-w-2xl max-h-[80vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
                  <div>
                    <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>
                      Conversation Transcript
                    </h2>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                        {selectedLog.visitor_name || 'Anonymous'}
                      </span>
                      {selectedLog.visitor_email && (
                        <span className="text-[12px]" style={{ color: 'var(--text-4)' }}>
                          {selectedLog.visitor_email}
                        </span>
                      )}
                      <span className="text-[12px]" style={{ color: 'var(--text-4)' }}>
                        {format(new Date(selectedLog.created_at), 'MMM d, yyyy h:mm a')}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedLog(null)}
                    className="p-1.5 rounded-lg hover:bg-[var(--bg-raised)]"
                  >
                    <X className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                  {Array.isArray(selectedLog.messages) && selectedLog.messages.length > 0 ? (
                    selectedLog.messages.map((msg, idx) => (
                      <div
                        key={idx}
                        className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        {msg.role === 'model' && (
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
                            style={{ background: 'var(--teal-600)' }}
                          >
                            <Bot className="w-3.5 h-3.5 text-white" />
                          </div>
                        )}
                        <div
                          className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-[13px] leading-relaxed ${
                            msg.role === 'user'
                              ? 'rounded-br-md'
                              : 'rounded-bl-md'
                          }`}
                          style={
                            msg.role === 'user'
                              ? { background: 'var(--teal-600)', color: 'white' }
                              : { background: 'var(--bg-raised)', color: 'var(--text-1)' }
                          }
                        >
                          <div>{msg.parts}</div>
                        </div>
                        {msg.role === 'user' && (
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
                            style={{ background: 'var(--bg-raised)', border: '1px solid var(--border)' }}
                          >
                            <User className="w-3.5 h-3.5" style={{ color: 'var(--text-2)' }} />
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-8">
                      <MessageCircle className="w-8 h-8 mx-auto mb-2" style={{ color: 'var(--text-4)' }} />
                      <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>No messages in this conversation</p>
                    </div>
                  )}
                </div>

                <div className="px-6 py-3 border-t" style={{ borderColor: 'var(--border)' }}>
                  <div className="flex items-center justify-between">
                    <span className="text-[12px]" style={{ color: 'var(--text-4)' }}>
                      Session: {selectedLog.session_id}
                    </span>
                    <span className="text-[12px]" style={{ color: 'var(--text-4)' }}>
                      {Array.isArray(selectedLog.messages) ? selectedLog.messages.length : 0} messages
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
