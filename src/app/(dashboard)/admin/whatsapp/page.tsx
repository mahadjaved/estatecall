'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import {
  AlertTriangle,
  ArrowLeft,
  BotOff,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Search,
  Send,
  Settings,
  PanelRight,
  Video,
  Zap,
  X,
  Check,
  ChevronDown,
  UserRound,
  Clock3,
  Trash2,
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

/** Attachment kinds offered by the paperclip menu. */
type AttachKind = 'image' | 'video' | 'document'

const ATTACH_OPTIONS: { kind: AttachKind; label: string; icon: typeof ImageIcon; color: string }[] = [
  { kind: 'image', label: 'Photos', icon: ImageIcon, color: '#bf59cf' },
  { kind: 'video', label: 'Videos', icon: Video, color: '#5f66cd' },
  { kind: 'document', label: 'Document', icon: FileText, color: '#5157ae' },
]

/** Accept strings mirror the server-side MIME allow-list in /api/whatsapp/media. */
const ATTACH_ACCEPT: Record<AttachKind, string> = {
  image: 'image/jpeg,image/png,image/webp',
  video: 'video/mp4,video/3gpp',
  document:
    'application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv',
}

interface PendingAttachment {
  kind: AttachKind
  url: string
  filename: string
}

/** Grow the composer with its content, capped so it never dominates the pane. */
function autoGrow(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 100)}px`
}
import type { Conversation, InboxFilter, Message, PublicConfig, Tag } from './types'
import { cn } from '@/lib/utils'
import { ORB_CLEARANCE, useKeepOrbAbove, useOrbClearance } from '@/hooks/use-assistant-corner'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { useModuleAccess } from '@/hooks/use-business-access'
import { addToast } from '@/lib/toast-store'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export default function WhatsAppPage() {
  const { canEdit, isOwner } = useModuleAccess('whatsapp')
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
  const [assignmentFilter, setAssignmentFilter] = useState<string | null>(null)
  const [salesAgents, setSalesAgents] = useState<Array<{ user_id: string; full_name: string }>>([])
  const [transferOpen, setTransferOpen] = useState(false)
  const [transferring, setTransferring] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [quickOpen, setQuickOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [clearing, setClearing] = useState(false)

  // Attachments
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null)
  const [pendingKind, setPendingKind] = useState<AttachKind | null>(null)
  const [uploading, setUploading] = useState(false)

  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === 'dark'

  const bottomRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  // The in-app assistant's orb floats in the bottom-right corner, where the
  // composer ends in Send. These let it rest just above the composer (and an
  // attachment waiting to be sent), and keep the newest message clear of it.
  // On a phone the chat list fills the screen, so its last row gets the same
  // room; on wider screens the list is nowhere near the orb and gets none.
  const chatListRef = useOrbClearance()
  const threadRef = useOrbClearance('end')
  const attachmentRowRef = useKeepOrbAbove()
  const composerRowRef = useKeepOrbAbove()
  const fileInputRef = useRef<HTMLInputElement>(null)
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

  const loadSalesAgents = useCallback(async () => {
    if (!isOwner) return
    try {
      const response = await fetch('/api/sales-agents', { cache: 'no-store' })
      if (!response.ok) return
      const json = await response.json()
      setSalesAgents(
        (json.agents || [])
          .filter((agent: { is_active: boolean; permissions: { whatsapp?: string } }) => agent.is_active && agent.permissions?.whatsapp === 'full')
          .map((agent: { user_id: string; full_name: string }) => ({ user_id: agent.user_id, full_name: agent.full_name }))
      )
    } catch {}
  }, [isOwner])

  useEffect(() => {
    ;(async () => {
      await Promise.all([loadConfig(), loadConversations(), loadTags(), loadSalesAgents()])
      setLoading(false)
    })()
  }, [loadConfig, loadConversations, loadTags, loadSalesAgents])

  useEffect(() => {
    if (activeId) loadThread(activeId)
    else setMessages([])
  }, [activeId, loadThread])

  // Global search entry points into this page.
  useDeepLinkAction({
    compose: () => { if (isOwner && canEdit) setComposeOpen(true) },
    settings: () => { if (canEdit) setShowSettings(true) },
  })

  // Deep-link from notifications: /admin/whatsapp?contact=<id>
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const contactId = params.get('contact')
    if (contactId) {
      setActiveId(contactId)
      params.delete('contact')
      const next = params.toString()
      const url = next ? `${window.location.pathname}?${next}` : window.location.pathname
      window.history.replaceState({}, '', url)
    }
  }, [])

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
    if (assignmentFilter) list = list.filter((c) => c.system_tag?.key === assignmentFilter)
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
  }, [conversations, search, filter, tagFilter, assignmentFilter])

  /** Open the OS picker filtered to the chosen attachment kind. */
  const pickFile = (kind: AttachKind) => {
    setPendingKind(kind)
    setAttachMenuOpen(false)
    // Let React commit the new `accept` before the picker opens, otherwise
    // the dialog filters on the previous kind.
    setTimeout(() => fileInputRef.current?.click(), 0)
  }

  /**
   * Upload to the public chat-media bucket and stage the result. We upload
   * immediately (rather than at send time) so the agent sees the attachment
   * confirmed before committing, and so a failed upload never produces a
   * half-sent message.
   */
  const uploadFile = async (file: File) => {
    setUploading(true)
    setSendError(null)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/whatsapp/media', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Upload failed')

      setAttachment({ kind: data.kind as AttachKind, url: data.url, filename: data.filename })
      composerRef.current?.focus()
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
      setPendingKind(null)
    }
  }

  const sendMessage = async () => {
    const content = draft.trim()
    if ((!content && !attachment) || !activeId || sending) return
    const pending = attachment
    setSending(true)
    setSendError(null)
    setDraft('')
    setAttachment(null)
    if (composerRef.current) composerRef.current.style.height = 'auto'

    const optimistic: Message = {
      id: `pending-${Date.now()}`,
      contact_id: activeId,
      business_id: config?.business_id || '',
      sender: 'agent',
      content: content || pending?.filename || '',
      message_type: pending ? pending.kind : 'text',
      media_url: pending?.url || null,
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
        body: JSON.stringify({
          contactId: activeId,
          content,
          ...(pending
            ? { mediaType: pending.kind, mediaUrl: pending.url, filename: pending.filename }
            : {}),
        }),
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
    const system_tag = status === 'closed'
      ? { key: 'closed', label: 'Closed', color: '#64748b' }
      : conversation.assigned_to
        ? { key: `agent:${conversation.assigned_to}`, label: conversation.assignee?.full_name || 'Sales Agent', color: '#7c3aed' }
        : { key: 'open', label: 'Open', color: '#16a34a' }
    patchConversation(conversation.id, { status, system_tag })
    await fetch(`/api/crm/contacts/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
  }

  const toggleBot = async (conversation: Conversation) => {
    const next = conversation.bot_status === 'active' ? 'paused' : 'active'
    const response = await fetch(`/api/whatsapp/conversations/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bot_status: next }),
    })
    if (!response.ok) return
    if (next === 'active') {
      // Handing back to AI releases the human transfer. A Sales Agent should
      // no longer retain the thread once it is AI-owned again.
      if (!isOwner) setActiveId(null)
      await loadConversations()
    } else {
      patchConversation(conversation.id, {
        bot_status: next,
        status: 'pending',
        system_tag: conversation.assigned_to
          ? conversation.system_tag
          : { key: 'waiting', label: 'Waiting', color: '#d97706' },
      })
    }
  }

  const transferChat = async (conversation: Conversation, userId: string) => {
    if (!isOwner || transferring) return
    setTransferring(true)
    try {
      const response = await fetch(`/api/whatsapp/conversations/${conversation.id}/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assigned_to: userId }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not transfer chat')
      const agent = salesAgents.find((item) => item.user_id === userId)
      patchConversation(conversation.id, {
        assigned_to: userId,
        assignee: { user_id: userId, full_name: agent?.full_name || 'Sales Agent' },
        status: 'pending',
        bot_status: 'paused',
        system_tag: { key: `agent:${userId}`, label: agent?.full_name || 'Sales Agent', color: '#7c3aed' },
      })
      setTransferOpen(false)
      addToast({ title: `Chat transferred to ${agent?.full_name || 'Sales Agent'}`, type: 'success', variant: 'compact' })
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not transfer chat', type: 'error', variant: 'compact' })
    } finally {
      setTransferring(false)
    }
  }

  const clearChat = async () => {
    if (!activeId || clearing) return
    setClearing(true)
    setSendError(null)
    try {
      const res = await fetch(`/api/whatsapp/conversations/${activeId}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to clear chat')
      setMessages([])
      setConversations((prev) =>
        prev.map((c) => (c.id === activeId ? { ...c, last_message: null, last_message_at: null, unread_count: 0 } : c))
      )
      setClearConfirmOpen(false)
      addToast({ title: 'Chat cleared', type: 'success', variant: 'compact' })
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to clear chat'
      setSendError(msg)
      addToast({ title: msg, type: 'error', variant: 'compact' })
    } finally {
      setClearing(false)
    }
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
      <div className="h-[calc(100vh-8rem)] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: WA.green }} />
      </div>
    )
  }

  if (showSettings && config) {
    return (
      <div className="h-full min-h-0 flex flex-col">
        <SettingsPanel config={config} onBack={() => setShowSettings(false)} onSaved={setConfig} />
      </div>
    )
  }

  const notConnected = !config || config.connection_status !== 'connected' || !config.is_active
  const groups = groupByDay(messages)
  const theme = dark ? WA.dark : WA.light

  return (
    <div
      className="flex flex-col"
      style={{
        // The dashboard layout renders /admin/whatsapp full-bleed (see
        // main-container.tsx), so the inbox owns the whole viewport below the
        // 4rem top bar — exactly like the real WhatsApp Web client.
        height: '100%',
        background: theme.appBg,
        color: theme.text,
      }}
    >
      {notConnected && (
        <div
          className="flex items-center justify-between gap-4 px-4 py-2.5 shrink-0"
          style={{ background: dark ? '#182229' : '#fff3cd', borderBottom: `1px solid ${theme.border}` }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
            <p className="text-[13px] truncate" style={{ color: theme.text }}>
              {config?.last_error
                ? `WhatsApp error: ${config.last_error}`
                : 'WhatsApp is not connected. Add your Meta credentials to start messaging.'}
            </p>
          </div>
          <button
            onClick={() => canEdit && setShowSettings(true)}
            disabled={!canEdit}
            className="shrink-0 rounded-md px-3 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
            style={{ background: WA.green }}
          >
            Configure
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        {/* ---------------------------------------------- Chat list panel */}
        <aside
          className={cn('w-full sm:w-[340px] lg:w-[400px] shrink-0 flex flex-col', active && 'hidden sm:flex')}
          style={{ background: theme.panelBg, borderRight: `1px solid ${theme.border}` }}
        >
          {/* Panel header */}
          <header
            className="h-[59px] shrink-0 flex items-center justify-between px-4"
            style={{ background: theme.headerBg }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                style={{ background: WA.green }}
              >
                <WhatsAppGlyph className="w-6 h-6 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-medium truncate" style={{ color: theme.text }}>
                  {config?.verified_name || 'WhatsApp Business'}
                </p>
                <p className="text-[12px] truncate" style={{ color: theme.textSecondary }}>
                  {config?.display_phone_number || (notConnected ? 'Not connected' : 'Connected')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {isOwner && canEdit ? (
                <IconButton title="New chat" onClick={() => setComposeOpen(true)} theme={theme}>
                  <MessageSquarePlus className="w-5 h-5" />
                </IconButton>
              ) : null}
              {canEdit ? (
                <IconButton title="Settings" onClick={() => setShowSettings(true)} theme={theme}>
                  <Settings className="w-5 h-5" />
                </IconButton>
              ) : null}
            </div>
          </header>

          {/* Search + filters */}
          <div className="shrink-0 px-3 py-2" style={{ background: theme.panelBg }}>
            <div
              className="flex items-center gap-3 rounded-lg px-3 h-9"
              style={{ background: dark ? '#202c33' : '#f0f2f5' }}
            >
              <Search className="w-4 h-4 shrink-0" style={{ color: theme.textSecondary }} />
              <input
                className="flex-1 bg-transparent text-[14px] outline-none min-w-0"
                style={{ color: theme.text }}
                placeholder="Search or start a new chat"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button onClick={() => setSearch('')} title="Clear search">
                  <X className="w-4 h-4" style={{ color: theme.textSecondary }} />
                </button>
              )}
            </div>

            <div className="flex gap-2 mt-2 overflow-x-auto no-scrollbar">
              {(['all', 'unread', 'open', 'pending', 'closed'] as InboxFilter[]).map((f) => {
                const on = filter === f
                return (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className="shrink-0 rounded-full px-3 py-1 text-[13px] capitalize transition-colors"
                    style={{
                      background: on ? (dark ? 'rgba(0,168,132,0.2)' : '#d9fdd3') : dark ? '#202c33' : '#f0f2f5',
                      color: on ? (dark ? '#7ae3c3' : '#027d69') : theme.textSecondary,
                    }}
                  >
                    {f}
                  </button>
                )
              })}
              {[...new Map(conversations.filter((conversation) => conversation.assigned_to && conversation.system_tag).map((conversation) => [conversation.system_tag.key, conversation.system_tag])).values()].map((tag) => {
                const on = assignmentFilter === tag.key
                return (
                  <button
                    key={tag.key}
                    onClick={() => setAssignmentFilter(on ? null : tag.key)}
                    className="shrink-0 rounded-full px-3 py-1 text-[13px] transition-colors"
                    style={{
                      background: on ? `${tag.color}26` : dark ? '#202c33' : '#f0f2f5',
                      color: on ? tag.color : theme.textSecondary,
                    }}
                  >
                    {tag.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Conversation rows */}
          <div ref={chatListRef} className="flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-8 py-16 text-center">
                <p className="text-[14px]" style={{ color: theme.textSecondary }}>
                  {search ? `No chats matching "${search}"` : 'No conversations yet'}
                </p>
              </div>
            ) : (
              filtered.map((conversation) => {
                const selected = conversation.id === activeId
                const unread = conversation.unread_count > 0
                return (
                  <button
                    key={conversation.id}
                    onClick={() => setActiveId(conversation.id)}
                    className="w-full flex items-center gap-3 pl-3 pr-4 text-left transition-colors"
                    style={{ background: selected ? theme.active : 'transparent' }}
                    onMouseEnter={(e) => {
                      if (!selected) e.currentTarget.style.background = theme.hover
                    }}
                    onMouseLeave={(e) => {
                      if (!selected) e.currentTarget.style.background = 'transparent'
                    }}
                  >
                    <Avatar name={conversation.name} phone={conversation.phone_number} size={49} />
                    <div
                      className="flex-1 min-w-0 py-3"
                      style={{ borderTop: `1px solid ${theme.border}` }}
                    >
                      <div className="flex justify-between items-baseline gap-2">
                        <span
                          className="text-[16px] truncate"
                          style={{ color: theme.text, fontWeight: unread ? 500 : 400 }}
                        >
                          {conversation.name || formatPhone(conversation.phone_number)}
                        </span>
                        <span
                          className="text-[12px] shrink-0"
                          style={{ color: unread ? WA.green : theme.textSecondary }}
                        >
                          {conversationTime(conversation.last_message_at)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center gap-2 mt-0.5">
                        <span
                          className="text-[14px] truncate flex items-center gap-1 min-w-0"
                          style={{ color: theme.textSecondary }}
                        >
                          {conversation.last_message && isOutgoing(conversation.last_message.sender) && (
                            <MessageTicks status={conversation.last_message.status} />
                          )}
                          <span className="truncate">
                            {conversation.last_message?.content || 'No messages yet'}
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {conversation.system_tag ? (
                            <span
                              className="max-w-[100px] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              style={{ background: `${conversation.system_tag.color}1f`, color: conversation.system_tag.color }}
                              title={conversation.system_tag.label || undefined}
                            >
                              {conversation.system_tag.label}
                            </span>
                          ) : null}
                          {conversation.bot_status === 'paused' && (
                            <BotOff className="w-3.5 h-3.5" style={{ color: theme.textSecondary }} />
                          )}
                          {unread && (
                            <span
                              className="min-w-[20px] h-5 px-1.5 rounded-full text-[12px] font-medium text-white flex items-center justify-center"
                              style={{ background: WA.green }}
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
            {filtered.length > 0 && <div style={{ height: ORB_CLEARANCE }} />}
          </div>
        </aside>

        {/* ------------------------------------------------- Chat surface */}
        <section className={cn('flex-1 min-w-0 flex flex-col', !active && 'hidden sm:flex')}>
          {!active ? (
            <div
              className="flex-1 flex flex-col items-center justify-center text-center px-8"
              style={{ background: dark ? '#222e35' : '#f0f2f5', borderBottom: `6px solid ${WA.green}` }}
            >
              <WhatsAppGlyph className="w-24 h-24 mb-6" style={{ color: dark ? '#364147' : '#d9dbdc' }} />
              <h2 className="text-[32px] font-light" style={{ color: theme.text }}>
                WhatsApp Business
              </h2>
              <p className="text-[14px] mt-3 max-w-md leading-relaxed" style={{ color: theme.textSecondary }}>
                Send and receive messages with your clients. Select a chat to get started, or start a new
                conversation.
              </p>
            </div>
          ) : (
            <>
              {/* Conversation header */}
              <header
                className="h-[59px] shrink-0 flex items-center justify-between gap-3 px-4"
                style={{ background: theme.headerBg, borderLeft: `1px solid ${theme.border}` }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    onClick={() => setActiveId(null)}
                    className="sm:hidden p-1 -ml-1 rounded-full"
                    style={{ color: theme.textSecondary }}
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <Avatar name={active.name} phone={active.phone_number} size={40} />
                  <div className="min-w-0">
                    <p className="text-[16px] truncate" style={{ color: theme.text }}>
                      {active.name || formatPhone(active.phone_number)}
                    </p>
                    <p className="text-[13px] truncate" style={{ color: theme.textSecondary }}>
                      {active.name ? formatPhone(active.phone_number) : 'WhatsApp contact'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canEdit ? (
                    <select
                      value={active.status}
                      onChange={(event) => void setStatus(active, event.target.value as 'open' | 'pending' | 'closed')}
                      className="hidden h-8 rounded-full border-0 px-2 text-[11px] font-medium outline-none sm:block"
                      style={{ background: dark ? '#111b21' : '#ffffff', color: theme.textSecondary }}
                      aria-label="Conversation status"
                    >
                      {!active.assigned_to ? <option value="open">Open</option> : null}
                      {active.assigned_to ? <option value="pending">In progress</option> : null}
                      <option value="closed">Closed</option>
                    </select>
                  ) : null}
                  {active.system_tag ? (
                    <span
                      className="hidden rounded-full px-2.5 py-1 text-[11px] font-semibold md:inline-flex"
                      style={{ background: `${active.system_tag.color}1f`, color: active.system_tag.color }}
                    >
                      {active.system_tag.label}
                    </span>
                  ) : null}
                  {isOwner && canEdit ? (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setTransferOpen((open) => !open)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium"
                        style={{ background: dark ? '#111b21' : '#ffffff', color: theme.textSecondary }}
                      >
                        {transferring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserRound className="h-3.5 w-3.5" />}
                        Transfer chat <ChevronDown className="h-3 w-3" />
                      </button>
                      {transferOpen ? (
                        <>
                          <button className="fixed inset-0 z-40" onClick={() => setTransferOpen(false)} aria-label="Close transfer menu" />
                          <div className="absolute right-0 top-10 z-50 min-w-[220px] rounded-lg border py-1 shadow-xl" style={{ background: dark ? '#233138' : '#ffffff', borderColor: theme.border }}>
                            {salesAgents.length === 0 ? (
                              <p className="px-3 py-2 text-xs" style={{ color: theme.textSecondary }}>No agent has WhatsApp Full Access.</p>
                            ) : salesAgents.map((agent) => (
                              <button
                                key={agent.user_id}
                                onClick={() => void transferChat(active, agent.user_id)}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px]"
                                style={{ color: theme.text }}
                              >
                                <UserRound className="h-3.5 w-3.5" />
                                <span className="flex-1">{agent.full_name}</span>
                                {active.assigned_to === agent.user_id ? <Check className="h-3.5 w-3.5" style={{ color: WA.green }} /> : null}
                              </button>
                            ))}
                          </div>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                  {canEdit ? <div
                    className="hidden md:flex items-center gap-2 rounded-full px-3 py-1.5"
                    style={{ background: dark ? '#111b21' : '#ffffff' }}
                  >
                    <span className="text-[12px]" style={{ color: theme.textSecondary }}>
                      AI
                    </span>
                    <Switch size="sm" checked={active.bot_status === 'active'} onChange={() => toggleBot(active)} />
                  </div> : null}
                  {canEdit ? (
                    <IconButton
                      title="Clear chat"
                      onClick={() => setClearConfirmOpen(true)}
                      theme={theme}
                    >
                      <Trash2 className="w-5 h-5" />
                    </IconButton>
                  ) : null}
                  <IconButton
                    title={sidebarOpen ? 'Hide contact info' : 'Contact info'}
                    onClick={() => setSidebarOpen(!sidebarOpen)}
                    theme={theme}
                  >
                    <PanelRight className="w-5 h-5" />
                  </IconButton>
                </div>
              </header>

              {active.ai_handoff_summary ? (
                <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2 text-[12px]" style={{ background: dark ? '#182229' : '#fff7e6', borderColor: theme.border, color: theme.textSecondary }}>
                  <BotOff className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate" title={active.ai_handoff_summary}>{active.ai_handoff_summary}</span>
                </div>
              ) : null}

              {/* Message list */}
              <div
                ref={threadRef}
                className="flex-1 overflow-y-auto py-4 space-y-2"
                style={{
                  background: theme.chatBg,
                  backgroundImage: CHAT_BACKGROUND,
                  backgroundBlendMode: dark ? 'soft-light' : 'normal',
                }}
              >
                {loadingThread ? (
                  <div className="h-full flex items-center justify-center">
                    <Loader2 className="w-6 h-6 animate-spin" style={{ color: theme.textSecondary }} />
                  </div>
                ) : groups.length === 0 ? (
                  <div className="h-full flex items-center justify-center px-8">
                    <p
                      className="rounded-lg px-4 py-2 text-[13px] text-center max-w-sm"
                      style={{ background: dark ? '#182229' : '#ffeecd', color: theme.text }}
                    >
                      No messages yet. Send the first one below.
                    </p>
                  </div>
                ) : (
                  groups.map((group) => (
                    <div key={group.key} className="space-y-1.5">
                      <div className="flex justify-center py-2">
                        <span
                          className="rounded-lg px-3 py-1 text-[12.5px] font-medium uppercase shadow-sm"
                          style={{ background: dark ? '#182229' : '#ffffff', color: theme.textSecondary }}
                        >
                          {group.label}
                        </span>
                      </div>
                      {group.messages.map((message) => (
                        <Bubble key={message.id} message={message} dark={dark} />
                      ))}
                    </div>
                  ))
                )}
                {/* Room for the assistant's orb under the newest message; no
                    height when the orb is elsewhere or off. */}
                <div
                  ref={bottomRef}
                  style={!loadingThread && groups.length > 0 ? { height: ORB_CLEARANCE } : undefined}
                />
              </div>

              {/* Errors */}
              {sendError && (
                <div
                  className="flex items-center justify-between gap-3 px-4 py-2 shrink-0"
                  style={{ background: dark ? '#3b2b2b' : '#fde8e8' }}
                >
                  <p className="text-[12.5px] flex items-center gap-2 text-red-600 dark:text-red-400">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {sendError}
                  </p>
                  <button onClick={() => setSendError(null)}>
                    <X className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                  </button>
                </div>
              )}

              {/* Attachment preview */}
              {attachment && (
                <div
                  ref={attachmentRowRef}
                  className="flex items-center gap-3 px-4 py-2.5 shrink-0"
                  style={{ background: theme.composerBg, borderTop: `1px solid ${theme.border}` }}
                >
                  {attachment.kind === 'image' ? (
                    <img src={attachment.url} alt="" className="w-11 h-11 rounded object-cover shrink-0" />
                  ) : (
                    <div
                      className="w-11 h-11 rounded flex items-center justify-center shrink-0"
                      style={{ background: dark ? '#111b21' : '#ffffff' }}
                    >
                      <AttachmentGlyph kind={attachment.kind} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] truncate" style={{ color: theme.text }}>
                      {attachment.filename}
                    </p>
                    <p className="text-[11.5px]" style={{ color: theme.textSecondary }}>
                      {attachment.kind} · ready to send
                    </p>
                  </div>
                  <button onClick={() => setAttachment(null)} title="Remove attachment">
                    <X className="w-4 h-4" style={{ color: theme.textSecondary }} />
                  </button>
                </div>
              )}

              {/* Composer */}
              {canEdit ? <div
                ref={composerRowRef}
                className="shrink-0 flex items-end gap-2 px-4 py-2"
                style={{ background: theme.composerBg }}
              >
                <div className="relative shrink-0">
                  <IconButton
                    title="Quick replies"
                    onClick={() => setQuickOpen(!quickOpen)}
                    theme={theme}
                    active={quickOpen}
                  >
                    <Zap className="w-5 h-5" />
                  </IconButton>
                  <QuickReplyPicker
                    open={quickOpen}
                    filter={draft.startsWith('/') ? draft : ''}
                    onSelect={(body) => {
                      setDraft(body)
                      setQuickOpen(false)
                    }}
                    onClose={() => setQuickOpen(false)}
                  />
                </div>

                <div className="relative shrink-0">
                  <IconButton
                    title="Attach"
                    onClick={() => setAttachMenuOpen(!attachMenuOpen)}
                    theme={theme}
                    active={attachMenuOpen}
                  >
                    {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Paperclip className="w-5 h-5" />}
                  </IconButton>

                  {attachMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setAttachMenuOpen(false)} />
                      <div
                        className="absolute bottom-12 left-0 z-50 rounded-lg py-2 min-w-[180px] shadow-xl"
                        style={{ background: dark ? '#233138' : '#ffffff', border: `1px solid ${theme.border}` }}
                      >
                        {ATTACH_OPTIONS.map((option) => (
                          <button
                            key={option.kind}
                            onClick={() => pickFile(option.kind)}
                            className="w-full flex items-center gap-3 px-4 py-2.5 text-[14px] transition-colors"
                            style={{ color: theme.text }}
                            onMouseEnter={(e) => (e.currentTarget.style.background = theme.hover)}
                            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                          >
                            <span
                              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-white"
                              style={{ background: option.color }}
                            >
                              <option.icon className="w-4 h-4" />
                            </span>
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Single-line-tall input that grows only as the user types. */}
                <div
                  className="flex-1 min-w-0 rounded-lg flex items-center"
                  style={{ background: theme.inputBg }}
                >
                  <textarea
                    ref={composerRef}
                    rows={1}
                    className="w-full bg-transparent resize-none outline-none px-3 py-[9px] text-[15px] leading-[21px] max-h-[100px]"
                    style={{ color: theme.text }}
                    placeholder={attachment ? 'Add a caption' : 'Type a message'}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value)
                      if (e.target.value.startsWith('/')) setQuickOpen(true)
                      autoGrow(e.target)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !quickOpen) {
                        e.preventDefault()
                        sendMessage()
                      }
                    }}
                  />
                </div>

                <button
                  onClick={sendMessage}
                  disabled={(!draft.trim() && !attachment) || sending || uploading}
                  title="Send"
                  className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-opacity disabled:opacity-40"
                  style={{ color: theme.textSecondary }}
                >
                  {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                </button>
              </div> : (
                <div className="flex shrink-0 items-center justify-center gap-2 px-4 py-3 text-xs" style={{ background: theme.composerBg, color: theme.textSecondary }}>
                  <Clock3 className="h-3.5 w-3.5" /> View only — replies and conversation changes are disabled.
                </div>
              )}
            </>
          )}
        </section>

        {/* ------------------------------------------------ Contact panel */}
        {active && sidebarOpen && (
          <aside
            className="hidden lg:flex w-[320px] shrink-0 flex-col overflow-hidden"
            style={{ background: theme.panelBg, borderLeft: `1px solid ${theme.border}` }}
          >
            <ContactSidebar
              conversation={active}
              readOnly={!canEdit}
              onClose={() => setSidebarOpen(false)}
              onUpdated={(patch) => patchConversation(active.id, patch)}
            />
          </aside>
        )}
      </div>

      {/* Hidden picker — one input reused for every attachment kind. */}
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        accept={pendingKind ? ATTACH_ACCEPT[pendingKind] : undefined}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) uploadFile(file)
        }}
      />

      {/* Clear chat confirmation.
          Uses the shadcn Dialog primitives for focus trapping, Escape-to-close
          and scroll lock, but keeps the WhatsApp palette inline — this screen
          is a deliberate WhatsApp Web clone, so a default-styled dialog would
          look out of place inside it. */}
      <Dialog
        open={clearConfirmOpen}
        onOpenChange={(next) => !clearing && setClearConfirmOpen(next)}
      >
        <DialogContent
          className="gap-0 overflow-hidden p-0 sm:max-w-sm"
          style={{ background: theme.panelBg, color: theme.text, borderColor: theme.border }}
        >
          <DialogHeader className="px-6 py-4" style={{ background: theme.headerBg }}>
            <DialogTitle className="flex items-center gap-2 text-[16px] font-medium">
              <Trash2 className="w-4 h-4 text-red-500" />
              Clear chat?
            </DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-3">
            <p className="text-[14px] leading-relaxed" style={{ color: theme.text }}>
              This will permanently delete all messages in this chat from the database.
            </p>
            <p className="text-[13px] leading-relaxed" style={{ color: theme.textSecondary }}>
              Contact details, tags, notes and assignment will be kept. This action cannot be undone.
            </p>
          </div>
          <div className="px-6 py-4 flex justify-end gap-3" style={{ background: theme.headerBg }}>
            <button
              onClick={() => setClearConfirmOpen(false)}
              disabled={clearing}
              className="px-4 py-2 rounded-lg text-[14px] disabled:opacity-60"
              style={{ color: theme.textSecondary, background: theme.inputBg, border: `1px solid ${theme.border}` }}
            >
              No, keep it
            </button>
            <button
              onClick={clearChat}
              disabled={clearing}
              className="px-5 py-2 rounded-lg text-[14px] font-medium text-white flex items-center gap-2 disabled:opacity-60"
              style={{ background: '#ef4444' }}
            >
              {clearing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              Yes, clear chat
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* New conversation — same reasoning as above: Dialog behaviour, WhatsApp skin. */}
      <Dialog open={composeOpen} onOpenChange={(next) => !composeBusy && setComposeOpen(next)}>
        <DialogContent
          className="gap-0 overflow-hidden p-0 sm:max-w-md"
          style={{ background: theme.panelBg, color: theme.text, borderColor: theme.border }}
        >
          <DialogHeader className="px-6 py-4" style={{ background: theme.headerBg }}>
            <DialogTitle className="text-[16px] font-medium">New chat</DialogTitle>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div className="space-y-1.5">
              <label className="text-[13px]" style={{ color: theme.textSecondary }}>
                Phone number (with country code)
              </label>
              <input
                className="w-full rounded-lg px-3 h-10 text-[14px] outline-none"
                style={{ background: theme.inputBg, color: theme.text, border: `1px solid ${theme.border}` }}
                placeholder="15550000000"
                value={composePhone}
                onChange={(e) => setComposePhone(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px]" style={{ color: theme.textSecondary }}>
                Message
              </label>
              <textarea
                className="w-full rounded-lg px-3 py-2 text-[14px] outline-none resize-none min-h-[100px]"
                style={{ background: theme.inputBg, color: theme.text, border: `1px solid ${theme.border}` }}
                placeholder="Type your first message..."
                value={composeText}
                onChange={(e) => setComposeText(e.target.value)}
              />
            </div>
            {composeError && <p className="text-[12.5px] text-red-500">{composeError}</p>}
          </div>
          <div className="px-6 py-4 flex justify-end gap-3" style={{ background: theme.headerBg }}>
            <button
              onClick={() => setComposeOpen(false)}
              className="px-4 py-2 rounded-lg text-[14px]"
              style={{ color: theme.textSecondary }}
            >
              Cancel
            </button>
            <button
              onClick={startConversation}
              disabled={composeBusy}
              className="px-5 py-2 rounded-lg text-[14px] font-medium text-white flex items-center gap-2 disabled:opacity-60"
              style={{ background: WA.green }}
            >
              {composeBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Send
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** WhatsApp's official glyph. */
function WhatsAppGlyph({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} style={style} aria-hidden>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884a9.82 9.82 0 0 1 6.988 2.898 9.83 9.83 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.82 11.82 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.88 11.88 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.82 11.82 0 0 0 20.465 3.49" />
    </svg>
  )
}

/** WhatsApp-style round icon button. */
function IconButton({
  children,
  title,
  onClick,
  theme,
  active,
}: {
  children: React.ReactNode
  title: string
  onClick: () => void
  theme: typeof WA.light | typeof WA.dark
  active?: boolean
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className="w-10 h-10 rounded-full flex items-center justify-center transition-colors"
      style={{ color: active ? WA.green : theme.textSecondary }}
      onMouseEnter={(e) => (e.currentTarget.style.background = theme.hover)}
      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
    >
      {children}
    </button>
  )
}

function AttachmentGlyph({ kind }: { kind: AttachKind }) {
  const option = ATTACH_OPTIONS.find((o) => o.kind === kind)
  if (!option) return null
  return <option.icon className="w-5 h-5" style={{ color: option.color }} />
}
