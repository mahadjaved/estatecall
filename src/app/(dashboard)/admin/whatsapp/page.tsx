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

  /* ---------------------------------------------------------------- */
  /* Data loading                                                      */
  /* ---------------------------------------------------------------- */

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/config')
      if (res.ok) {
        const data = await res.json()
        setConfig(data.config as PublicConfig)
      }
    } catch {
      /* handled by the banner below */
    }
  }, [])

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/conversations')
      if (res.ok) {
        const data = await res.json()
        setConversations((data.conversations || []) as Conversation[])
      }
    } catch {
      /* keep previous list */
    }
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
    } catch {
      /* tags are optional chrome */
    }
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

  /* Realtime: new messages + contact changes stream straight into the UI. */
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

  /* Polling safety net for deployments without Supabase realtime enabled. */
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

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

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
      setSendError('Network error — message not sent')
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
      setComposeError('Enter a full phone number with country code and a message.')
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
      if (!res.ok) {
        setComposeError(data.error || 'Failed to send')
      } else {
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

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  if (loading) {
    return (
      <div style={{ height: 'calc(100vh - 8rem)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: WA.green }} />
      </div>
    )
  }

  if (showSettings && config) {
    return <SettingsPanel config={config} onBack={() => setShowSettings(false)} onSaved={setConfig} />
  }

  const notConnected = !config || config.connection_status !== 'connected' || !config.is_active
  const groups = groupByDay(messages)

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      style={{ height: 'calc(100vh - 8rem)', display: 'flex', flexDirection: 'column', gap: '12px' }}
    >
      {notConnected && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '10px',
            background: '#fffbeb',
            border: '1px solid #fde68a',
          }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: '#b45309' }} />
          <span className="text-[12.5px]" style={{ color: '#92400e', flex: 1 }}>
            {config?.last_error
              ? `WhatsApp error: ${config.last_error}`
              : !config?.has_access_token || !config?.phone_number_id
                ? 'WhatsApp is not connected yet. Add your Meta Phone Number ID and access token to start sending and receiving messages.'
                : !config?.is_active
                  ? 'The WhatsApp channel is switched off. Turn it on in settings to receive messages.'
                  : 'WhatsApp connection needs attention.'}
          </span>
          <button
            onClick={() => setShowSettings(true)}
            style={{
              padding: '6px 12px',
              borderRadius: '7px',
              border: 'none',
              background: '#b45309',
              color: 'white',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Open settings
          </button>
        </div>
      )}

      <div
        style={{
          flex: 1,
          display: 'flex',
          minHeight: 0,
          borderRadius: '12px',
          overflow: 'hidden',
          border: '1px solid var(--border)',
          boxShadow: '0 1px 3px rgba(11,20,26,0.08)',
        }}
      >
        {/* Sidebar */}
        <div
          style={{
            width: '360px',
            minWidth: '300px',
            display: 'flex',
            flexDirection: 'column',
            background: 'white',
            borderRight: `1px solid ${WA.border}`,
          }}
        >
          <div
            style={{
              padding: '10px 16px',
              background: WA.panel,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              minHeight: '60px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <MessageCircle className="w-5 h-5 shrink-0" style={{ color: WA.icon }} />
              <div style={{ minWidth: 0 }}>
                <div className="text-[15px] font-bold" style={{ color: WA.textPrimary }}>
                  WhatsApp
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: WA.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {config?.display_phone_number || 'Not connected'}
                </div>
              </div>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: config?.connection_status === 'connected' ? WA.green : '#ef4444',
                  flexShrink: 0,
                }}
              />
            </div>
            <div style={{ display: 'flex', gap: '2px' }}>
              <IconButton title="New chat" onClick={() => setComposeOpen(true)}>
                <MessageSquarePlus className="w-5 h-5" style={{ color: WA.icon }} />
              </IconButton>
              <IconButton title="Refresh" onClick={loadConversations}>
                <RefreshCw className="w-4 h-4" style={{ color: WA.icon }} />
              </IconButton>
              <IconButton title="Settings" onClick={() => setShowSettings(true)}>
                <Settings className="w-5 h-5" style={{ color: WA.icon }} />
              </IconButton>
            </div>
          </div>

          <div style={{ padding: '8px 12px', borderBottom: `1px solid ${WA.border}` }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '0 12px',
                height: '36px',
                borderRadius: '8px',
                background: WA.panel,
              }}
            >
              <Search className="w-4 h-4 shrink-0" style={{ color: WA.icon }} />
              <input
                placeholder="Search name or number"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  flex: 1,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: '13.5px',
                  color: WA.textPrimary,
                }}
              />
            </div>

            {/* Status filters */}
            <div style={{ display: 'flex', gap: '5px', marginTop: '8px', flexWrap: 'wrap' }}>
              {(['all', 'unread', 'open', 'pending', 'closed'] as InboxFilter[]).map((f) => {
                const active = filter === f
                const count =
                  f === 'unread'
                    ? conversations.filter((c) => c.unread_count > 0).length
                    : f === 'all'
                      ? conversations.length
                      : conversations.filter((c) => (c.status || 'open') === f).length
                return (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    style={{
                      padding: '3px 10px',
                      borderRadius: '999px',
                      border: `1px solid ${active ? WA.green : WA.border}`,
                      background: active ? WA.green : 'transparent',
                      color: active ? 'white' : WA.textSecondary,
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      textTransform: 'capitalize',
                    }}
                  >
                    {f}
                    {count > 0 && <span style={{ opacity: 0.75 }}> {count}</span>}
                  </button>
                )
              })}
            </div>

            {/* Tag filters */}
            {allTags.length > 0 && (
              <div style={{ display: 'flex', gap: '5px', marginTop: '6px', flexWrap: 'wrap' }}>
                {allTags.map((tag) => {
                  const active = tagFilter === tag.id
                  return (
                    <button
                      key={tag.id}
                      onClick={() => setTagFilter(active ? null : tag.id)}
                      style={{
                        padding: '2px 9px',
                        borderRadius: '999px',
                        border: `1px solid ${tag.color}`,
                        background: active ? tag.color : `${tag.color}14`,
                        color: active ? 'white' : tag.color,
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {tag.name}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <div style={{ padding: '48px 24px', textAlign: 'center' }}>
                <MessageCircle className="w-10 h-10 mx-auto" style={{ color: '#d1d7db' }} />
                <p className="text-[13px]" style={{ color: WA.textSecondary, marginTop: '12px', lineHeight: 1.6 }}>
                  {search
                    ? 'No conversations match your search.'
                    : 'No conversations yet. Once someone messages your WhatsApp number, the chat appears here.'}
                </p>
              </div>
            ) : (
              filtered.map((conversation) => {
                const selected = conversation.id === activeId
                const preview = conversation.last_message
                return (
                  <button
                    key={conversation.id}
                    onClick={() => setActiveId(conversation.id)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      gap: '13px',
                      alignItems: 'center',
                      padding: '10px 14px',
                      border: 'none',
                      borderBottom: `1px solid ${WA.border}`,
                      background: selected ? '#f0f2f5' : 'white',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <Avatar name={conversation.name} phone={conversation.phone_number} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'baseline' }}>
                        <span
                          style={{
                            fontSize: '15px',
                            color: WA.textPrimary,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {conversation.name || formatPhone(conversation.phone_number)}
                        </span>
                        <span
                          style={{
                            fontSize: '11.5px',
                            color: conversation.unread_count > 0 ? WA.green : WA.textSecondary,
                            flexShrink: 0,
                          }}
                        >
                          {conversationTime(preview?.timestamp || conversation.last_message_at)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center', marginTop: '2px' }}>
                        <span
                          style={{
                            fontSize: '13px',
                            color: WA.textSecondary,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            minWidth: 0,
                          }}
                        >
                          {preview && isOutgoing(preview.sender) && <MessageTicks status={preview.status} />}
                          {preview?.content || 'No messages yet'}
                        </span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          {(conversation.tags || []).slice(0, 2).map((tag) => (
                            <span
                              key={tag.id}
                              title={tag.name}
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                background: tag.color,
                                flexShrink: 0,
                              }}
                            />
                          ))}
                          {conversation.status === 'closed' && (
                            <span style={{ fontSize: '10px', color: WA.textSecondary, fontWeight: 600 }}>Closed</span>
                          )}
                          {conversation.status === 'pending' && (
                            <span style={{ fontSize: '10px', color: '#b45309', fontWeight: 600 }}>Pending</span>
                          )}
                          {conversation.bot_status === 'paused' && <BotOff className="w-3.5 h-3.5" style={{ color: '#f59e0b' }} />}
                          {conversation.unread_count > 0 && (
                            <span
                              style={{
                                minWidth: 20,
                                height: 20,
                                borderRadius: 10,
                                background: WA.green,
                                color: 'white',
                                fontSize: '11px',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '0 6px',
                              }}
                            >
                              {conversation.unread_count}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Thread */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            background: WA.chatBg,
            backgroundImage: CHAT_BACKGROUND,
          }}
        >
          {!active ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '18px',
                background: '#f7f8fa',
                borderBottom: `6px solid ${WA.green}`,
                padding: '24px',
              }}
            >
              <div
                style={{
                  width: 90,
                  height: 90,
                  borderRadius: '50%',
                  background: '#dfe5e7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MessageCircle className="w-11 h-11" style={{ color: '#cfd4d6' }} />
              </div>
              <div style={{ textAlign: 'center', maxWidth: '460px' }}>
                <p className="text-[28px] font-light" style={{ color: '#41525d', marginBottom: '10px' }}>
                  WhatsApp Web
                </p>
                <p className="text-[13.5px]" style={{ color: WA.textSecondary, lineHeight: 1.7 }}>
                  Messages sent to your WhatsApp Business number land here in real time. The AI assistant replies
                  automatically — pause it on any chat to take over yourself.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Thread header */}
              <div
                style={{
                  padding: '9px 16px',
                  background: WA.panel,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  minHeight: '60px',
                  borderBottom: `1px solid ${WA.border}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <IconButton title="Back" onClick={() => setActiveId(null)}>
                    <ArrowLeft className="w-5 h-5" style={{ color: WA.icon }} />
                  </IconButton>
                  <Avatar name={active.name} phone={active.phone_number} size={40} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '16px',
                        color: WA.textPrimary,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {active.name || formatPhone(active.phone_number)}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <Phone className="w-3 h-3" style={{ color: WA.textSecondary }} />
                      <span style={{ fontSize: '12px', color: WA.textSecondary }}>{formatPhone(active.phone_number)}</span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                  <select
                    value={active.status || 'open'}
                    onChange={(e) => setStatus(active, e.target.value as 'open' | 'pending' | 'closed')}
                    title="Conversation status"
                    style={{
                      padding: '5px 8px',
                      borderRadius: '7px',
                      border: `1px solid ${WA.border}`,
                      background: 'white',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: WA.textPrimary,
                      cursor: 'pointer',
                      outline: 'none',
                    }}
                  >
                    <option value="open">Open</option>
                    <option value="pending">Pending</option>
                    <option value="closed">Closed</option>
                  </select>
                  {active.bot_status === 'active' ? (
                    <Bot className="w-4 h-4" style={{ color: WA.green }} />
                  ) : (
                    <BotOff className="w-4 h-4" style={{ color: '#f59e0b' }} />
                  )}
                  <span className="text-[12px]" style={{ color: WA.textSecondary, whiteSpace: 'nowrap' }}>
                    {active.bot_status === 'active' ? 'AI replying' : 'You are replying'}
                  </span>
                  <Switch size="sm" checked={active.bot_status === 'active'} onChange={() => toggleBot(active)} />
                  <IconButton title={sidebarOpen ? 'Hide contact details' : 'Show contact details'} onClick={() => setSidebarOpen((v) => !v)}>
                    <PanelRight className="w-5 h-5" style={{ color: sidebarOpen ? WA.green : WA.icon }} />
                  </IconButton>
                </div>
              </div>

              {/* Messages */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '18px 6% 8px', minHeight: 0 }}>
                {loadingThread ? (
                  <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Loader2 className="w-6 h-6 animate-spin" style={{ color: WA.icon }} />
                  </div>
                ) : messages.length === 0 ? (
                  <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div
                      style={{
                        padding: '10px 16px',
                        background: '#ffeecd',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        color: '#54656f',
                        textAlign: 'center',
                        maxWidth: '420px',
                        lineHeight: 1.6,
                      }}
                    >
                      No messages yet in this conversation.
                    </div>
                  </div>
                ) : (
                  groups.map((group) => (
                    <div key={group.key}>
                      <div style={{ display: 'flex', justifyContent: 'center', margin: '14px 0' }}>
                        <span
                          style={{
                            padding: '5px 12px',
                            background: '#ffffff',
                            borderRadius: '7px',
                            fontSize: '11.5px',
                            fontWeight: 500,
                            color: WA.textSecondary,
                            boxShadow: '0 1px 0.5px rgba(11,20,26,0.13)',
                          }}
                        >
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

              {sendError && (
                <div
                  style={{
                    padding: '8px 16px',
                    background: '#fef2f2',
                    borderTop: '1px solid #fecaca',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: '#b91c1c' }} />
                  <span className="text-[12px]" style={{ color: '#991b1b', flex: 1 }}>
                    {sendError}
                  </span>
                  <button onClick={() => setSendError(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
                    <X className="w-4 h-4" style={{ color: '#b91c1c' }} />
                  </button>
                </div>
              )}

              {/* Composer */}
              <div style={{ padding: '9px 16px', background: WA.panel, display: 'flex', alignItems: 'flex-end', gap: '10px', position: 'relative' }}>
                <QuickReplyPicker
                  open={quickOpen}
                  filter={draft.startsWith('/') ? draft : ''}
                  onSelect={(bodyText) => {
                    setDraft(bodyText)
                    setQuickOpen(false)
                  }}
                  onClose={() => setQuickOpen(false)}
                />
                <button
                  type="button"
                  title="Quick replies"
                  onClick={() => setQuickOpen((v) => !v)}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    border: 'none',
                    background: quickOpen ? '#dcfce7' : 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Zap className="w-5 h-5" style={{ color: quickOpen ? WA.greenDark : WA.icon }} />
                </button>
                <textarea
                  rows={1}
                  placeholder="Type a message, or / for quick replies"
                  value={draft}
                  onChange={(e) => {
                    const v = e.target.value
                    setDraft(v)
                    // Typing "/" at the start opens the quick-reply picker.
                    if (v.startsWith('/')) setQuickOpen(true)
                    else if (quickOpen && !v.startsWith('/')) setQuickOpen(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !quickOpen) {
                      e.preventDefault()
                      sendMessage()
                    }
                  }}
                  style={{
                    flex: 1,
                    resize: 'none',
                    maxHeight: '120px',
                    padding: '11px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    outline: 'none',
                    background: 'white',
                    fontSize: '15px',
                    lineHeight: '20px',
                    color: WA.textPrimary,
                    fontFamily: 'inherit',
                  }}
                />
                <button
                  onClick={sendMessage}
                  disabled={!draft.trim() || sending}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    border: 'none',
                    background: draft.trim() && !sending ? WA.green : '#d1d7db',
                    cursor: draft.trim() && !sending ? 'pointer' : 'default',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {sending ? (
                    <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'white' }} />
                  ) : (
                    <Send className="w-5 h-5" style={{ color: draft.trim() ? 'white' : '#8696a0', marginLeft: 2 }} />
                  )}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Contact / CRM sidebar */}
        {active && sidebarOpen && (
          <ContactSidebar
            key={active.id}
            conversation={active}
            onClose={() => setSidebarOpen(false)}
            onUpdated={(patch) => patchConversation(active.id, patch)}
          />
        )}
      </div>

      {/* New chat modal */}
      {composeOpen && (
        <div
          onClick={() => !composeBusy && setComposeOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(11,20,26,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 200,
            padding: '20px',
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '440px',
              background: 'var(--bg-surface, white)',
              borderRadius: '14px',
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="text-[16px] font-bold" style={{ color: 'var(--text-1)' }}>
                New conversation
              </h2>
              <button onClick={() => setComposeOpen(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
                <X className="w-5 h-5" style={{ color: 'var(--text-3)' }} />
              </button>
            </div>

            <input
              className="input-field"
              placeholder="Phone number with country code, e.g. 15551234567"
              value={composePhone}
              onChange={(e) => setComposePhone(e.target.value)}
            />
            <textarea
              className="input-field"
              rows={4}
              placeholder="Your message"
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              style={{ resize: 'vertical', fontFamily: 'inherit' }}
            />

            <p className="text-[11.5px]" style={{ color: 'var(--text-3)', lineHeight: 1.6, margin: 0 }}>
              WhatsApp only allows free-form messages within 24 hours of the customer&apos;s last message. Outside that
              window Meta requires an approved message template.
            </p>

            {composeError && (
              <div className="text-[12px]" style={{ color: '#b91c1c' }}>
                {composeError}
              </div>
            )}

            <button
              onClick={startConversation}
              disabled={composeBusy}
              style={{
                padding: '11px',
                borderRadius: '9px',
                border: 'none',
                background: WA.green,
                color: 'white',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: composeBusy ? 'wait' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              {composeBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              Send message
            </button>
          </motion.div>
        </div>
      )}
    </motion.div>
  )
}

function IconButton({ children, onClick, title }: { children: React.ReactNode; onClick: () => void; title: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      style={{
        width: 34,
        height: 34,
        borderRadius: '50%',
        border: 'none',
        background: 'transparent',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(0,0,0,0.06)')}
      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
    >
      {children}
    </button>
  )
}
