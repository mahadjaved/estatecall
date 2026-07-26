'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  BotOff,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  Search,
  Send,
  Settings,
  PanelRight,
  Zap,
  X,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import SettingsPanel from './settings-panel'
import ContactSidebar from './contact-sidebar'
import QuickReplyPicker from './quick-replies'
import {
  Avatar,
  Bubble,
  CHAT_BACKGROUND,
  MessageTicks,
  Switch,
  WA,
  conversationTime,
  formatPhone,
  groupByDay,
  isOutgoing,
} from './ui'
import type { Conversation, InboxFilter, Message, PublicConfig, Tag } from './types'
import { cn } from '@/lib/utils'

export default function WhatsAppPage() {
  const [config, setConfig] = useState<PublicConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [showSettings, setShowSettings] = useState(false)

  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loadingThread, setLoadingThread] = useState(false)

  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  const [composeOpen, setComposeOpen] = useState(false)
  const [composePhone, setComposePhone] = useState('')
  const [composeText, setComposeText] = useState('')
  const [composeBusy, setComposeBusy] = useState(false)
  const [composeError, setComposeError] = useState<string | null>(null)

  const [filter, setFilter] = useState<InboxFilter>('all')
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [allTags, setAllTags] = useState<Tag[]>([])
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [quickOpen, setQuickOpen] = useState(false)

  const bottomRef = useRef<HTMLDivElement>(null)
  const activeIdRef = useRef<string | null>(null)
  activeIdRef.current = activeId

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/config')
      if (res.ok) {
        const data = await res.json()
        setConfig(data.config as PublicConfig)
      }
    } catch {}
  }, [])

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/conversations')
      if (res.ok) {
        const data = await res.json()
        setConversations((data.conversations || []) as Conversation[])
      }
    } catch {}
  }, [])

  const loadThread = useCallback(async (contactId: string) => {
    setLoadingThread(true)
    try {
      const res = await fetch(`/api/whatsapp/conversations/${contactId}`)
      if (res.ok) {
        const data = await res.json()
        setMessages((data.messages || []) as Message[])
        setConversations((prev) => prev.map((c) => (c.id === contactId ? { ...c, unread_count: 0 } : c)))
      }
    } catch {
      setMessages([])
    }
    setLoadingThread(false)
  }, [])

  const loadTags = useCallback(async () => {
    try {
      const res = await fetch('/api/crm/tags')
      if (res.ok) setAllTags((await res.json()).tags || [])
    } catch {}
  }, [])

  useEffect(() => {
    ;(async () => {
      await Promise.all([loadConfig(), loadConversations(), loadTags()])
      setLoading(false)
    })()
  }, [loadConfig, loadConversations, loadTags])

  useEffect(() => {
    if (activeId) loadThread(activeId)
    else setMessages([])
  }, [activeId, loadThread])

  useEffect(() => {
    const businessId = config?.business_id
    if (!businessId) return
    const supabase = createClient()
    if (!supabase) return

    const channel = supabase
      .channel(`whatsapp-inbox-${businessId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `business_id=eq.${businessId}` },
        (payload: { new: Record<string, unknown> }) => {
          const message = payload.new as unknown as Message
          if (message.contact_id === activeIdRef.current) {
            setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
          }
          loadConversations()
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `business_id=eq.${businessId}` },
        (payload: { new: Record<string, unknown> }) => {
          const message = payload.new as unknown as Message
          setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, ...message } : m)))
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contacts', filter: `business_id=eq.${businessId}` },
        () => loadConversations()
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [config?.business_id, loadConversations])

  useEffect(() => {
    const timer = setInterval(() => {
      loadConversations()
      if (activeIdRef.current) {
        fetch(`/api/whatsapp/conversations/${activeIdRef.current}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return
            setMessages((prev) => {
              const next = (data.messages || []) as Message[]
              return next.length === prev.length && next[next.length - 1]?.id === prev[prev.length - 1]?.id ? prev : next
            })
          })
          .catch(() => {})
      }
    }, 15000)
    return () => clearInterval(timer)
  }, [loadConversations])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const active = useMemo(() => conversations.find((c) => c.id === activeId) || null, [conversations, activeId])

  const filtered = useMemo(() => {
    let list = conversations
    if (filter === 'unread') list = list.filter((c) => c.unread_count > 0)
    else if (filter !== 'all') list = list.filter((c) => (c.status || 'open') === filter)
    if (tagFilter) list = list.filter((c) => (c.tags || []).some((t) => t.id === tagFilter))
    const q = search.trim().toLowerCase()
    if (q) {
      const digits = q.replace(/\D/g, '')
      list = list.filter(
        (c) =>
          (c.name || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          (digits.length > 0 && c.phone_number.includes(digits))
      )
    }
    return list
  }, [conversations, search, filter, tagFilter])

  const sendMessage = async () => {
    const content = draft.trim()
    if (!content || !activeId || sending) return
    setSending(true)
    setSendError(null)
    setDraft('')
    const optimistic: Message = {
      id: `pending-${Date.now()}`,
      contact_id: activeId,
      business_id: config?.business_id || '',
      sender: 'agent',
      content,
      message_type: 'text',
      media_url: null,
      wa_message_id: null,
      status: 'pending',
      error_message: null,
      timestamp: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optimistic])
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactId: activeId, content }),
      })
      const data = await res.json()
      setMessages((prev) => {
        const withoutOptimistic = prev.filter((m) => m.id !== optimistic.id)
        const stored = (data.messages || []) as Message[]
        if (stored.length === 0) {
          return res.ok ? withoutOptimistic : [...withoutOptimistic, { ...optimistic, status: 'failed', error_message: data.error }]
        }
        const seen = new Set(withoutOptimistic.map((m) => m.id))
        return [...withoutOptimistic, ...stored.filter((m) => !seen.has(m.id))]
      })
      if (!res.ok) setSendError(data.error || 'Failed to send message')
    } catch {
      setMessages((prev) =>
        prev.map((m) => (m.id === optimistic.id ? { ...m, status: 'failed', error_message: 'Network error' } : m))
      )
      setSendError('Network error')
    }
    setSending(false)
    loadConversations()
  }

  const patchConversation = useCallback((id: string, patch: Partial<Conversation>) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }, [])

  const setStatus = async (conversation: Conversation, status: 'open' | 'pending' | 'closed') => {
    patchConversation(conversation.id, { status })
    await fetch(`/api/crm/contacts/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
  }

  const toggleBot = async (conversation: Conversation) => {
    const next = conversation.bot_status === 'active' ? 'paused' : 'active'
    setConversations((prev) => prev.map((c) => (c.id === conversation.id ? { ...c, bot_status: next } : c)))
    await fetch(`/api/whatsapp/conversations/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bot_status: next }),
    })
  }

  const startConversation = async () => {
    const phone = composePhone.replace(/\D/g, '')
    const text = composeText.trim()
    if (phone.length < 8 || !text) {
      setComposeError('Enter a full phone number and a message.')
      return
    }
    setComposeBusy(true)
    setComposeError(null)
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: phone, content: text }),
      })
      const data = await res.json()
      if (!res.ok) setComposeError(data.error || 'Failed to send')
      else {
        setComposeOpen(false)
        setComposePhone('')
        setComposeText('')
        await loadConversations()
        if (data.contact?.id) setActiveId(data.contact.id)
      }
    } catch {
      setComposeError('Network error')
    }
    setComposeBusy(false)
  }

  if (loading) {
    return (
      <div className="h-[calc(100vh-12rem)] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    )
  }

  if (showSettings && config) {
    return <SettingsPanel config={config} onBack={() => setShowSettings(false)} onSaved={setConfig} />
  }

  const notConnected = !config || config.connection_status !== 'connected' || !config.is_active
  const groups = groupByDay(messages)

  return (
    <div className="h-[calc(100vh-10rem)] flex flex-col gap-4 animate-in fade-in duration-500">
      {notConnected && (
        <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 p-4 rounded-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
             <AlertTriangle className="w-5 h-5 text-amber-600" />
             <p className="text-sm text-amber-800 dark:text-amber-400 font-medium">
                {config?.last_error ? `WhatsApp Error: ${config.last_error}` : "WhatsApp is not fully configured. Connect your Meta account to enable messaging."}
             </p>
          </div>
          <button onClick={() => setShowSettings(true)} className="btn-primary h-8 px-4 text-xs bg-amber-600 hover:bg-amber-700">
             Configure
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 bg-card border rounded-2xl shadow-sm flex overflow-hidden">
        {/* Sidebar */}
        <div className="w-80 lg:w-96 border-r flex flex-col bg-background">
          <div className="p-4 border-b bg-muted/20 flex items-center justify-between">
             <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center">
                   <MessageCircle className="w-6 h-6 text-emerald-500" />
                </div>
                <div>
                   <h2 className="text-sm font-bold">Inbox</h2>
                   <div className="flex items-center gap-1.5 mt-0.5">
                      <span className={cn("w-2 h-2 rounded-full", config?.connection_status === 'connected' ? "bg-emerald-500" : "bg-red-500")} />
                      <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-tight">
                         {config?.connection_status === 'connected' ? 'Live' : 'Offline'}
                      </span>
                   </div>
                </div>
             </div>
             <div className="flex items-center gap-1">
                <button onClick={() => setComposeOpen(true)} className="p-2 hover:bg-muted rounded-full transition-colors" title="New Chat">
                   <MessageSquarePlus className="w-5 h-5 text-muted-foreground" />
                </button>
                <button onClick={() => setShowSettings(true)} className="p-2 hover:bg-muted rounded-full transition-colors" title="Settings">
                   <Settings className="w-5 h-5 text-muted-foreground" />
                </button>
             </div>
          </div>

          <div className="p-3 border-b space-y-3">
             <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input 
                  className="w-full bg-muted/50 border rounded-lg h-9 pl-10 text-xs focus:ring-1 focus:ring-primary outline-none"
                  placeholder="Search chats..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
             </div>
             <div className="flex gap-1 overflow-x-auto pb-1 no-scrollbar">
                {(['all', 'unread', 'open', 'pending', 'closed'] as InboxFilter[]).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={cn(
                      "px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider transition-colors whitespace-nowrap",
                      filter === f ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"
                    )}
                  >
                    {f}
                  </button>
                ))}
             </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y">
            {filtered.length === 0 ? (
              <div className="p-12 text-center flex flex-col items-center">
                 <MessageCircle className="w-12 h-12 text-muted/20 mb-4" />
                 <p className="text-xs text-muted-foreground">No conversations found</p>
              </div>
            ) : (
              filtered.map((conversation) => {
                const selected = conversation.id === activeId
                return (
                  <button
                    key={conversation.id}
                    onClick={() => setActiveId(conversation.id)}
                    className={cn(
                      "w-full p-4 flex gap-3 text-left transition-colors",
                      selected ? "bg-muted/50 border-l-4 border-l-primary" : "hover:bg-muted/20 border-l-4 border-l-transparent"
                    )}
                  >
                    <Avatar name={conversation.name} phone={conversation.phone_number} size={44} />
                    <div className="flex-1 min-w-0">
                       <div className="flex justify-between items-baseline mb-0.5">
                          <span className="text-sm font-bold truncate">{conversation.name || formatPhone(conversation.phone_number)}</span>
                          <span className="text-[10px] text-muted-foreground">{conversationTime(conversation.last_message_at)}</span>
                       </div>
                       <div className="flex justify-between items-center gap-2">
                          <p className="text-xs text-muted-foreground truncate flex-1">
                             {conversation.last_message?.content || "No messages yet"}
                          </p>
                          {conversation.unread_count > 0 && (
                            <span className="bg-emerald-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                               {conversation.unread_count}
                            </span>
                          )}
                       </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Chat Area */}
        <div className="flex-1 flex flex-col min-w-0 bg-zinc-50 dark:bg-zinc-900/50 relative">
          {!active ? (
            <div className="flex-1 flex flex-col items-center justify-center p-12 text-center space-y-6">
               <div className="w-24 h-24 rounded-full bg-muted flex items-center justify-center">
                  <MessageCircle className="w-12 h-12 text-muted-foreground/30" />
               </div>
               <div className="max-w-xs">
                  <h3 className="text-xl font-bold">Select a conversation</h3>
                  <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                     Your WhatsApp Business messages will appear here. Choose a contact to start chatting.
                  </p>
               </div>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="p-4 border-b bg-card flex items-center justify-between gap-4">
                 <div className="flex items-center gap-3 min-w-0">
                    <button onClick={() => setActiveId(null)} className="lg:hidden p-2 hover:bg-muted rounded-full">
                       <ArrowLeft className="w-5 h-5" />
                    </button>
                    <Avatar name={active.name} phone={active.phone_number} size={40} />
                    <div className="min-w-0">
                       <h3 className="text-sm font-bold truncate">{active.name || formatPhone(active.phone_number)}</h3>
                       <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                          <span className={cn("w-1.5 h-1.5 rounded-full", active.bot_status === 'active' ? "bg-emerald-500" : "bg-amber-500")} />
                          {active.bot_status === 'active' ? "AI Agent active" : "Manual mode"}
                       </div>
                    </div>
                 </div>

                 <div className="flex items-center gap-3">
                    <div className="hidden md:flex items-center gap-2 bg-muted/50 rounded-lg px-2 py-1 border">
                       <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">AI Agent</span>
                       <Switch size="sm" checked={active.bot_status === 'active'} onChange={() => toggleBot(active)} />
                    </div>
                    <button onClick={() => setSidebarOpen(!sidebarOpen)} className={cn("p-2 rounded-lg transition-colors", sidebarOpen ? "bg-primary/10 text-primary" : "hover:bg-muted text-muted-foreground")}>
                       <PanelRight className="w-5 h-5" />
                    </button>
                 </div>
              </div>

              {/* Messages Area */}
              <div className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar" style={{ backgroundImage: CHAT_BACKGROUND }}>
                 {loadingThread ? (
                   <div className="h-full flex items-center justify-center">
                      <Loader2 className="w-8 h-8 animate-spin text-muted-foreground/20" />
                   </div>
                 ) : (
                   groups.map((group) => (
                     <div key={group.key} className="space-y-4">
                        <div className="flex justify-center">
                           <span className="bg-card/80 backdrop-blur px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest border shadow-sm text-muted-foreground">
                              {group.label}
                           </span>
                        </div>
                        {group.messages.map((message) => (
                           <Bubble key={message.id} message={message} />
                        ))}
                     </div>
                   ))
                 )}
                 <div ref={bottomRef} />
              </div>

              {/* Input Area */}
              <div className="p-4 border-t bg-card space-y-4">
                 {sendError && (
                   <div className="bg-destructive/10 border border-destructive/20 p-2 rounded text-[10px] text-destructive flex items-center justify-between">
                      <p className="flex items-center gap-2 font-medium"><AlertTriangle className="w-3 h-3" /> {sendError}</p>
                      <button onClick={() => setSendError(null)}><X className="w-3 h-3" /></button>
                   </div>
                 )}
                 <div className="flex items-end gap-3 max-w-5xl mx-auto relative">
                    <button onClick={() => setQuickOpen(!quickOpen)} className={cn("w-10 h-10 rounded-full flex items-center justify-center transition-colors shrink-0", quickOpen ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80")}>
                       <Zap className="w-5 h-5" />
                    </button>
                    <div className="flex-1 relative">
                       <QuickReplyPicker
                         open={quickOpen}
                         filter={draft.startsWith('/') ? draft : ''}
                         onSelect={(body) => {setDraft(body); setQuickOpen(false)}}
                         onClose={() => setQuickOpen(false)}
                       />
                       <textarea 
                         className="w-full bg-muted/30 border-none focus:ring-0 rounded-2xl p-3 text-sm min-h-[44px] max-h-[160px] resize-none pr-12"
                         placeholder="Type a message..."
                         value={draft}
                         onChange={(e) => {
                            setDraft(e.target.value)
                            if (e.target.value.startsWith('/')) setQuickOpen(true)
                            e.target.style.height = 'auto'
                            e.target.style.height = `${e.target.scrollHeight}px`
                         }}
                         onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !quickOpen) {
                               e.preventDefault()
                               sendMessage()
                            }
                         }}
                       />
                       <button 
                         onClick={sendMessage}
                         disabled={!draft.trim() || sending}
                         className="absolute right-1 bottom-1 w-8 h-8 bg-primary text-primary-foreground rounded-full flex items-center justify-center shadow-sm disabled:opacity-50"
                       >
                          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                       </button>
                    </div>
                 </div>
              </div>
            </>
          )}
        </div>

        {/* Details Sidebar */}
        {active && sidebarOpen && (
          <div className="w-80 border-l bg-background">
             <ContactSidebar 
               conversation={active} 
               onClose={() => setSidebarOpen(false)}
               onUpdated={(patch) => patchConversation(active.id, patch)}
             />
          </div>
        )}
      </div>

      {/* New Conversation Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm" onClick={() => !composeBusy && setComposeOpen(false)}>
           <div className="bg-card border rounded-2xl shadow-2xl w-full max-w-md animate-in zoom-in-95 duration-200 overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="p-6 border-b bg-muted/20 flex items-center justify-between">
                 <h3 className="font-bold">New Message</h3>
                 <button onClick={() => setComposeOpen(false)}><X className="w-5 h-5" /></button>
              </div>
              <div className="p-6 space-y-4">
                 <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Recipient Phone</label>
                    <input className="input-field" placeholder="e.g. 15550000000" value={composePhone} onChange={e => setComposePhone(e.target.value)} />
                 </div>
                 <div className="space-y-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Message</label>
                    <textarea className="input-field min-h-[120px]" placeholder="Type your first message..." value={composeText} onChange={e => setComposeText(e.target.value)} />
                 </div>
                 {composeError && <p className="text-xs text-destructive">{composeError}</p>}
              </div>
              <div className="p-6 border-t bg-muted/20 flex justify-end gap-3">
                 <button onClick={() => setComposeOpen(false)} className="btn-secondary">Cancel</button>
                 <button onClick={startConversation} disabled={composeBusy} className="btn-primary min-w-[120px]">
                    {composeBusy ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}
                    Send
                 </button>
              </div>
           </div>
        </div>
      )}
    </div>
  )
}
