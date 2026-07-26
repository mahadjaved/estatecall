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
  Loader2,
  Eye,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  CalendarDays,
  Filter,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { cn } from '@/lib/utils'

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

const PAGE_SIZE = 15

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
    setLoading(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

    if (!business) return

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
    if (dateFrom) query = query.gte('created_at', dateFrom)
    if (dateTo) query = query.lte('created_at', dateTo + 'T23:59:59Z')

    const { data, count } = await query.range(from, to)
    setLogs(data || [])
    setTotalCount(count ?? 0)
    setLoading(false)
  }, [page, search, sortOrder, dateFrom, dateTo])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  const totalPages = Math.ceil(totalCount / PAGE_SIZE)

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Interaction Logs</h1>
        <p className="text-muted-foreground font-medium">History of all AI-driven customer conversations.</p>
      </div>

      <div className="bg-card border rounded-2xl p-4 shadow-sm space-y-4">
         <div className="flex flex-col lg:flex-row gap-4">
            <div className="relative flex-1">
               <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
               <input 
                 className="input-field pl-10 h-11" 
                 placeholder="Search by name, email or content..." 
                 value={search}
                 onChange={e => setSearch(e.target.value)}
               />
            </div>
            <div className="flex gap-2">
               <div className="relative flex-1 lg:w-44">
                  <CalendarDays className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input type="date" className="input-field pl-10 h-11 text-xs" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
               </div>
               <div className="relative flex-1 lg:w-44">
                  <CalendarDays className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input type="date" className="input-field pl-10 h-11 text-xs" value={dateTo} onChange={e => setDateTo(e.target.value)} />
               </div>
            </div>
            <button 
              onClick={() => setSortOrder(o => o === 'desc' ? 'asc' : 'desc')}
              className="btn-secondary h-11 px-4 flex gap-2 text-xs font-bold uppercase tracking-wider shrink-0"
            >
               <ArrowUpDown className="w-4 h-4" /> {sortOrder === 'desc' ? 'Newest' : 'Oldest'}
            </button>
         </div>
      </div>

      <div className="bg-card border rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="bg-muted/30 border-b text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                <th className="text-left px-6 py-4">Visitor Identity</th>
                <th className="text-left px-6 py-4">Session Context</th>
                <th className="text-left px-6 py-4">Timeline</th>
                <th className="text-right px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                [1,2,3,4,5].map(i => (
                  <tr key={i}><td colSpan={4} className="px-6 py-4"><div className="h-10 bg-muted animate-pulse rounded-lg" /></td></tr>
                ))
              ) : logs.length === 0 ? (
                <tr>
                   <td colSpan={4} className="py-24 text-center">
                      <ScrollText className="w-12 h-12 text-muted/20 mx-auto mb-4" />
                      <p className="text-muted-foreground font-medium">No logs found for this period.</p>
                   </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/5 transition-colors group">
                    <td className="px-6 py-4">
                       <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs">
                             {(log.visitor_name || 'A')[0]}
                          </div>
                          <div>
                             <p className="text-sm font-bold leading-none">{log.visitor_name || 'Anonymous Visitor'}</p>
                             <p className="text-[10px] text-muted-foreground mt-1">{log.visitor_email || 'No email shared'}</p>
                          </div>
                       </div>
                    </td>
                    <td className="px-6 py-4">
                       <div className="space-y-1">
                          <p className="text-[10px] font-mono text-muted-foreground uppercase">ID: {log.session_id.slice(0, 12)}...</p>
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                             <MessageCircle className="w-3 h-3" /> {Array.isArray(log.messages) ? log.messages.length : 0} exchanges
                          </div>
                       </div>
                    </td>
                    <td className="px-6 py-4">
                       <p className="text-xs font-medium">{format(new Date(log.created_at), 'MMM d, h:mm a')}</p>
                    </td>
                    <td className="px-6 py-4 text-right">
                       <button 
                         onClick={() => setSelectedLog(log)}
                         className="btn-secondary h-8 px-3 text-[10px] font-bold uppercase tracking-wider group-hover:bg-primary group-hover:text-primary-foreground group-hover:border-primary transition-all"
                       >
                          View Full Tape
                       </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="p-4 border-t flex items-center justify-between bg-muted/20">
             <p className="text-xs text-muted-foreground font-medium">Page {page} of {totalPages}</p>
             <div className="flex gap-1">
                <button 
                  disabled={page === 1} 
                  onClick={() => setPage(p => p - 1)}
                  className="p-2 border rounded-lg hover:bg-card disabled:opacity-30 transition-colors"
                ><ChevronLeft className="w-4 h-4" /></button>
                <button 
                  disabled={page === totalPages} 
                  onClick={() => setPage(p => p + 1)}
                  className="p-2 border rounded-lg hover:bg-card disabled:opacity-30 transition-colors"
                ><ChevronRight className="w-4 h-4" /></button>
             </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {selectedLog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm" onClick={() => setSelectedLog(null)}>
             <motion.div 
               initial={{ opacity: 0, scale: 0.95 }}
               animate={{ opacity: 1, scale: 1 }}
               className="bg-card border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden" 
               onClick={e => e.stopPropagation()}
             >
                <div className="p-6 border-b bg-muted/20 flex items-center justify-between">
                   <div>
                      <h3 className="font-bold text-lg leading-tight">Conversation Analysis</h3>
                      <p className="text-xs text-muted-foreground mt-1 font-mono uppercase">Session {selectedLog.session_id}</p>
                   </div>
                   <button onClick={() => setSelectedLog(null)} className="p-2 hover:bg-muted rounded-full"><X className="w-5 h-5" /></button>
                </div>
                
                <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-zinc-50 dark:bg-zinc-900/20">
                   {selectedLog.messages.map((msg, idx) => (
                     <div key={idx} className={cn("flex items-start gap-4", msg.role === 'user' ? "flex-row-reverse" : "")}>
                        <div className={cn(
                           "w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 border shadow-sm",
                           msg.role === 'model' ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground"
                        )}>
                           {msg.role === 'model' ? <Bot className="w-4 h-4" /> : <User className="w-4 h-4" />}
                        </div>
                        <div className={cn(
                           "p-4 rounded-2xl text-sm leading-relaxed max-w-[80%] shadow-sm border",
                           msg.role === 'model' ? "bg-card rounded-tl-none" : "bg-primary/5 rounded-tr-none border-primary/20"
                        )}>
                           {msg.parts}
                        </div>
                     </div>
                   ))}
                </div>

                <div className="p-4 border-t bg-muted/20 flex justify-between items-center px-6">
                   <div className="flex items-center gap-4">
                      <div className="flex items-center gap-1.5">
                         <div className="w-2 h-2 rounded-full bg-emerald-500" />
                         <span className="text-[10px] font-bold uppercase tracking-tighter text-muted-foreground">Successfully Logged</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">{format(new Date(selectedLog.created_at), 'MMMM d, yyyy h:mm a')}</span>
                   </div>
                   <button onClick={() => setSelectedLog(null)} className="btn-secondary h-8 px-4 text-[10px] font-bold uppercase tracking-wider">Close Tape</button>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}
