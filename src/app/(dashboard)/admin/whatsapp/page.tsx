'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import dynamic from 'next/dynamic'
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
import ContactSidebar from './contact-sidebar'
import type { InteractiveMessage } from '@/lib/whatsapp/interactive'
import type { TemplateSelection } from './template-composer'
import { customerWindowEnds } from '@/lib/whatsapp/templates'
import {
  Avatar,
  Bubble,
  CHAT_BACKGROUND,
  MessageTicks,
  Switch,
  WA,
  conversationTime,
  contactAddress,
  groupByDay,
  isOutgoing,
} from './ui'

/** Attachment kinds offered by the paperclip menu. */
type AttachKind = 'image' | 'video' | 'document'
type AttachmentMedia = AttachKind | 'audio'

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
  kind: AttachmentMedia
  url: string
  path: string
  filename: string
  voice?: boolean
}

/** Grow the composer with its content, capped so it never dominates the pane. */
function mergeMessages(first: Message[], second: Message[]) {
  const byId = new Map(first.map((message) => [message.id, message]))
  for (const message of second) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) =>
    Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id)
  )
}

async function submitMessage(body: Record<string, unknown>) {
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, requestId: crypto.randomUUID() }),
  }
  try {
    return await fetch('/api/whatsapp/send', request)
  } catch {
    // The server's durable request key makes a transport retry safe.
    return fetch('/api/whatsapp/send', request)
  }
}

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

function InboxToolLoading() {
  return <p role="status" className="p-3 text-sm text-muted-foreground">Loading…</p>
}

const SettingsPanel = dynamic(() => import('./settings-panel'), { loading: InboxToolLoading })
const QuickReplyPicker = dynamic(() => import('./quick-replies'), { loading: InboxToolLoading })
const VoiceRecorder = dynamic(() => import('./voice-recorder'), { loading: InboxToolLoading })
const MediaGallery = dynamic(() => import('./media-gallery'), { loading: InboxToolLoading })
const InteractiveComposer = dynamic(() => import('./interactive-composer'), { loading: InboxToolLoading })
const TemplateComposer = dynamic(() => import('./template-composer'), { loading: InboxToolLoading })

export default function WhatsAppPage() {
  const { canEdit, isOwner } = useModuleAccess('whatsapp')
  const [config, setConfig] = useState<PublicConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [showSettings, setShowSettings] = useState(false)

  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null)
  const [listCursor, setListCursor] = useState<string | null>(null)
  const [listError, setListError] = useState(false)
  const [loadingList, setLoadingList] = useState(true)
  const listRequest = useRef<AbortController | null>(null)
  const listDepth = useRef(1)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loadingThread, setLoadingThread] = useState(false)
  const [voiceContact, setVoiceContact] = useState<string | null>(null)
  const [mediaGalleryId, setMediaGalleryId] = useState<string | null>(null)
  const [historyCursor, setHistoryCursor] = useState<string | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const threadSession = useRef<AbortController | null>(null)
  const followLatest = useRef(true)
  const scrollAnchor = useRef<{ height: number; top: number } | null>(null)

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [drafting, setDrafting] = useState(false)
  const [enterSends, setEnterSends] = useState(true)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const drafts = useRef(new Map<string, { text: string; attachment: PendingAttachment | null; reply: Message | null }>())
  const draftContact = useRef<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  const [composeOpen, setComposeOpen] = useState(false)
  const [composePhone, setComposePhone] = useState('')
  const [interactiveDraft, setInteractiveDraft] = useState<{ contactId: string; initial: InteractiveMessage | null } | null>(null)
  const [templateContact, setTemplateContact] = useState<string | null>(null)
  const [composeMatches, setComposeMatches] = useState<Conversation[]>([])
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
  const markOrbClearance = useOrbClearance('end')
  const threadViewport = useRef<HTMLDivElement | null>(null)
  const threadRef = useCallback((element: HTMLDivElement | null) => {
    threadViewport.current = element
    markOrbClearance(element)
  }, [markOrbClearance])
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

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 200)
    return () => window.clearTimeout(timer)
  }, [search])

  const listFilters = useMemo(() => new URLSearchParams({
    search: debouncedSearch, status: filter, tag: tagFilter ?? '', assignment: assignmentFilter ?? '',
  }).toString(), [debouncedSearch, filter, tagFilter, assignmentFilter])
  const currentListFilters = useRef(listFilters)
  currentListFilters.current = listFilters

  const loadConversations = useCallback(async (filters = currentListFilters.current, after?: string) => {
    if (listRequest.current) return
    const controller = new AbortController()
    listRequest.current = controller
    setLoadingList(true)
    setListError(false)
    try {
      const params = new URLSearchParams(filters)
      const rows: Conversation[] = []
      let cursor = after ?? null
      const pages = after ? 1 : listDepth.current
      for (let page = 0; page < pages; page += 1) {
        if (cursor) params.set('before', cursor)
        const res = await fetch(`/api/whatsapp/conversations?${params}`, { signal: controller.signal })
        if (!res.ok) throw new Error('Could not load conversations')
        const data = await res.json()
        rows.push(...data.conversations)
        cursor = data.nextCursor ?? null
        if (!cursor) break
      }
      if (controller.signal.aborted || currentListFilters.current !== filters) return
      if (after) listDepth.current += 1
      setConversations(previous => {
        const updated = new Map(after ? previous.map(row => [row.id, row]) : [])
        for (const row of rows) {
          if (!updated.has(row.id)) updated.set(row.id, row)
        }
        return Array.from(updated.values())
      })
      setListCursor(cursor)
      const selected = rows.find((row) => row.id === activeIdRef.current)
      if (selected) setSelectedConversation(selected)
    } catch {
      if (!controller.signal.aborted && currentListFilters.current === filters) setListError(true)
    } finally {
      if (listRequest.current === controller) {
        listRequest.current = null
        setLoadingList(false)
      }
    }
  }, [])

  useEffect(() => {
    listDepth.current = 1
    setListCursor(null)
    setConversations([])
    void loadConversations(listFilters)
    return () => {
      listRequest.current?.abort()
      listRequest.current = null
    }
  }, [listFilters, loadConversations])

  const loadThread = useCallback(async (contactId: string, signal: AbortSignal, refresh = false) => {
    if (!refresh) {
      setLoadingThread(true)
      setHistoryError(null)
    }
    try {
      const res = await fetch(`/api/whatsapp/conversations/${contactId}`, { signal })
      if (signal.aborted || activeIdRef.current !== contactId) return
      if (res.status === 404) {
        setSelectedConversation(null)
        setActiveId(null)
        return
      }
      if (!res.ok) throw new Error('Could not load messages.')
      const data = await res.json()
      if (signal.aborted || activeIdRef.current !== contactId) return
      setMessages((prev) => mergeMessages(prev, data.messages))
      if (!refresh) setHistoryCursor(data.nextCursor)
      setSelectedConversation((prev) => prev?.id === contactId
        ? { ...prev, ...data.contact, phone_number: data.contact.phone_number || '' }
        : prev)
      setConversations((prev) => prev.map((c) =>
        c.id === contactId ? { ...c, unread_count: data.contact.unread_count } : c
      ))
    } catch {
      if (!refresh && !signal.aborted && activeIdRef.current === contactId) {
        setHistoryError('Could not load messages.')
      }
    } finally {
      if (!refresh && !signal.aborted && activeIdRef.current === contactId) setLoadingThread(false)
    }
  }, [])

  const loadOlder = async () => {
    const signal = threadSession.current?.signal
    if (!activeId || !historyCursor || loadingOlder || !signal || signal.aborted) return
    setLoadingOlder(true)
    setHistoryError(null)
    try {
      const query = new URLSearchParams({ before: historyCursor })
      const res = await fetch(`/api/whatsapp/conversations/${activeId}?${query}`, { signal })
      if (!res.ok) throw new Error('Could not load older messages.')
      const data = await res.json()
      if (signal.aborted || activeIdRef.current !== activeId) return
      const viewport = threadViewport.current
      if (viewport) scrollAnchor.current = { height: viewport.scrollHeight, top: viewport.scrollTop }
      setMessages((prev) => mergeMessages(data.messages, prev))
      setHistoryCursor(data.nextCursor)
    } catch {
      if (!signal.aborted && activeIdRef.current === activeId) setHistoryError('Could not load older messages.')
    } finally {
      if (!signal.aborted && activeIdRef.current === activeId) setLoadingOlder(false)
    }
  }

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
    let active = true
    void loadConfig().then(() => { if (active) setLoading(false) })
    void loadTags()
    return () => { active = false }
  }, [loadConfig, loadTags])

  useEffect(() => {
    void loadSalesAgents()
  }, [loadSalesAgents])

  useEffect(() => {
    const controller = new AbortController()
    threadSession.current = controller
    setMessages([])
    setMediaGalleryId(null)
    setVoiceContact(null)
    setHistoryCursor(null)
    setHistoryError(null)
    setSendError(null)
    setLoadingOlder(false)
    scrollAnchor.current = null
    followLatest.current = true
    if (activeId) void loadThread(activeId, controller.signal)
    return () => {
      threadSession.current?.abort()
      threadSession.current = null
    }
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

    let refreshTimer: number | undefined
    const refreshList = () => {
      if (document.hidden || refreshTimer !== undefined) return
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined
        if (!document.hidden) void loadConversations()
      }, 150)
    }

    const channel = supabase
      .channel(`whatsapp-inbox-${businessId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `business_id=eq.${businessId}` },
        (payload: { new: Record<string, unknown> }) => {
          const message = payload.new as unknown as Message
          if (message.contact_id === activeIdRef.current) {
            setMessages((prev) => mergeMessages(prev, [message]))
          }
          refreshList()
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
        refreshList
      )
      .subscribe()

    return () => {
      window.clearTimeout(refreshTimer)
      supabase.removeChannel(channel)
    }
  }, [config?.business_id, loadConversations])

  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return
      void loadConversations()
      const signal = threadSession.current?.signal
      if (activeIdRef.current && signal) void loadThread(activeIdRef.current, signal, true)
    }
    const timer = setInterval(refresh, 15000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [loadConversations, loadThread])

  useLayoutEffect(() => {
    const viewport = threadViewport.current
    if (!viewport || loadingThread) return
    if (scrollAnchor.current) {
      const { height, top } = scrollAnchor.current
      viewport.scrollTop = top + viewport.scrollHeight - height
      scrollAnchor.current = null
    } else if (followLatest.current) {
      viewport.scrollTop = viewport.scrollHeight
    }
  }, [messages, loadingThread])

  useEffect(() => {
    if (!canEdit) return
    const heartbeat = () => {
      if (!document.hidden) void fetch('/api/whatsapp/presence', { method: 'POST' }).catch(() => {})
    }
    heartbeat()
    const timer = setInterval(heartbeat, 30_000)
    window.addEventListener('focus', heartbeat)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', heartbeat)
    }
  }, [canEdit])

  const active = conversations.find((c) => c.id === activeId)
    ?? (selectedConversation?.id === activeId ? selectedConversation : null)
  const filtered = conversations
  const [clock, setClock] = useState(() => Date.now())
  const windowEnds = customerWindowEnds(active?.last_inbound_at)
  const windowOpen = windowEnds > clock

  useEffect(() => {
    const now = Date.now()
    setClock(now)
    if (windowEnds <= now) return
    const timer = setTimeout(() => setClock(Date.now()), windowEnds - now)
    return () => clearTimeout(timer)
  }, [windowEnds])

  useEffect(() => {
    if (!activeId) return
    const controller = new AbortController()
    const query = new URLSearchParams({ contact: activeId })
    void fetch(`/api/whatsapp/conversations?${query}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!controller.signal.aborted && activeIdRef.current === activeId && data?.conversations[0]) {
          setSelectedConversation(data.conversations[0])
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [activeId])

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
  const uploadFile = async (file: File, voice = false) => {
    const contactId = activeId
    setUploading(true)
    setSendError(null)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/whatsapp/media', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Upload failed')

      if (activeIdRef.current !== contactId) return
      setReplyTo(null)
      setAttachment({ kind: data.kind as AttachmentMedia, url: data.url, path: data.path, filename: data.filename, voice })
      composerRef.current?.focus()
    } catch (err) {
      if (activeIdRef.current === contactId) setSendError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
      setPendingKind(null)
    }
  }

  useLayoutEffect(() => {
    const previous = draftContact.current
    if (previous === activeId) return
    if (previous) drafts.current.set(previous, { text: draft, attachment, reply: replyTo })
    draftContact.current = activeId
    const restored = activeId ? drafts.current.get(activeId) : undefined
    setDraft(restored?.text ?? '')
    setAttachment(restored?.attachment ?? null)
    setReplyTo(restored?.reply ?? null)
    setQuickOpen(false)
  }, [activeId, draft, attachment, replyTo])

  const sendMessage = async () => {
    const content = draft.trim()
    if ((!content && !attachment) || !activeId || sending) return
    if (customerWindowEnds(active?.last_inbound_at) <= Date.now()) {
      setSendError('Use an approved template to start or resume this chat.')
      return
    }
    const pending = attachment
    const quote = replyTo?.contact_id === activeId && !pending ? replyTo : null
    setReplyTo(null)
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
    followLatest.current = true
    setMessages((prev) => mergeMessages(prev, [optimistic]))
    try {
      const res = await submitMessage({
        contactId: activeId,
        content,
        ...(quote ? { replyToId: quote.id } : {}),
        ...(pending
          ? { mediaType: pending.kind, mediaPath: pending.path, filename: pending.filename, voice: pending.voice }
          : {}),
      })
      const data = await res.json()
      if (activeIdRef.current !== optimistic.contact_id) return
      setMessages((prev) => {
        const withoutOptimistic = prev.filter((m) => m.id !== optimistic.id)
        const stored = (data.messages || []) as Message[]
        if (stored.length === 0) {
          return res.ok || data.deliveryUnknown
            ? withoutOptimistic
            : mergeMessages(withoutOptimistic, [{ ...optimistic, status: 'failed', error_message: data.error }])
        }
        return mergeMessages(stored, withoutOptimistic)
      })
      if (!res.ok) setSendError(data.error || 'Failed to send message')
    } catch {
      setMessages((prev) =>
        prev.map((m) => (m.id === optimistic.id ? { ...m, status: 'failed', error_message: 'Network error' } : m))
      )
      if (activeIdRef.current === optimistic.contact_id) setSendError('Network error')
    } finally {
      setSending(false)
      void loadConversations()
    }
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

  useEffect(() => {
    setEnterSends(window.localStorage.getItem('whatsapp.enterSends') !== 'false')
  }, [])

  const generateDraft = async (contactId: string) => {
    setDrafting(true)
    setSendError(null)
    try {
      const res = await fetch('/api/whatsapp/draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not draft a reply')
      if (activeIdRef.current === contactId) {
        setDraft((current) => current.trim() ? current : data.draft)
        composerRef.current?.focus()
      }
    } catch (err) {
      if (activeIdRef.current === contactId) setSendError(err instanceof Error ? err.message : 'Could not draft a reply')
    } finally {
      setDrafting(false)
    }
  }

  const reactToMessage = async (message: Message, emoji: string) => {
    try {
      const result = await fetch('/api/whatsapp/react', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: message.id, emoji }),
      })
      const data = await result.json()
      if (!result.ok) throw new Error(data.error || 'Could not react')
      if (activeIdRef.current !== message.contact_id) return
      setMessages((prev) => prev.map((item) => item.id === message.id ? {
        ...item,
        reactions: [
          ...item.reactions?.filter((reaction) => reaction.actor !== 'business') ?? [],
          ...(emoji ? [{ emoji, actor: 'business' as const }] : []),
        ],
      } : item))
    } catch (err) {
      if (activeIdRef.current === message.contact_id) {
        setSendError(err instanceof Error ? err.message : 'Could not react')
      }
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
      if (activeIdRef.current === activeId) {
        threadSession.current?.abort()
        threadSession.current = new AbortController()
        setMessages([])
        setHistoryCursor(null)
        setHistoryError(null)
        setLoadingThread(false)
        setLoadingOlder(false)
      }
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

  useEffect(() => {
    if (!composeOpen || composePhone.trim().length < 2) {
      setComposeMatches([])
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const query = new URLSearchParams({ search: composePhone })
      void fetch(`/api/whatsapp/conversations?${query}`, { signal: controller.signal })
        .then((response) => response.ok ? response.json() : null)
        .then((data) => {
          if (!controller.signal.aborted) setComposeMatches(data?.conversations.slice(0, 5) ?? [])
        })
        .catch(() => {})
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [composeOpen, composePhone])

  const sendTemplate = async (selection: TemplateSelection) => {
    const phone = composePhone.replace(/\D/g, '')
    if (!templateContact && phone.length < 8) {
      setComposeError('Enter a full phone number with its country code.')
      return
    }

    setComposeBusy(true)
    setComposeError(null)
    try {
      const res = await submitMessage({ ...selection, ...(templateContact
        ? { contactId: templateContact }
        : { to: phone }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to send template')
      setComposeOpen(false)
      setTemplateContact(null)
      setComposePhone('')
      void loadConversations()
      if (data.contact?.id === activeIdRef.current) {
        setMessages((prev) => mergeMessages(prev, data.messages || []))
      } else if (data.contact?.id) {
        setActiveId(data.contact.id)
      }
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : 'Could not send template')
    } finally {
      setComposeBusy(false)
    }
  }

  const threadMessages = useMemo(() => messages.filter(message => message.contact_id === activeId), [messages, activeId])
  const groups = useMemo(() => groupByDay(threadMessages), [threadMessages])
  const messagesByProviderId = useMemo(() => new Map(
    threadMessages.filter(message => message.wa_message_id).map(message => [message.wa_message_id, message])
  ), [threadMessages])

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
              {(['all', 'unread', 'waiting', 'expiring', 'unassigned', 'open', 'pending', 'closed'] as InboxFilter[]).map((f) => {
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
                    {f === 'waiting' ? 'Awaiting reply' : f === 'expiring' ? 'Window expiring' : f}
                  </button>
                )
              })}
              {salesAgents.map((agent) => ({
                key: `agent:${agent.user_id}`, label: agent.full_name, color: '#7c3aed',
              })).map((tag) => {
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
            {(loadingList || search !== debouncedSearch) && filtered.length === 0 ? (
              <div role="status" className="px-4 py-6 text-center text-sm">Loading conversations</div>
            ) : listError && filtered.length === 0 ? null : filtered.length === 0 ? (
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
                    onClick={() => {
                      setSelectedConversation(conversation)
                      setActiveId(conversation.id)
                    }}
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
                          {conversation.name || contactAddress(conversation)}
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
            {(listCursor || listError) && (
              <div className="flex justify-center py-3">
                <button type="button" disabled={loadingList} className="rounded px-3 py-1.5 text-sm underline"
                  onClick={() => void loadConversations(listFilters, listError ? undefined : listCursor ?? undefined)}>
                  {listError ? 'Retry loading conversations' : loadingList ? 'Loading conversations' : 'Load more conversations'}
                </button>
              </div>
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
                      {active.name || contactAddress(active)}
                    </p>
                    <p className="text-[13px] truncate" style={{ color: theme.textSecondary }}>
                      {active.name ? contactAddress(active) : 'WhatsApp contact'}
                      {active.assignee?.full_name && ` ? ${active.assignee.full_name}`}
                      {active.assignee?.available === true && ' ? Active in inbox'}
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
                onScroll={(event) => {
                  const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
                  followLatest.current = scrollHeight - scrollTop - clientHeight < 48
                }}
                className="flex-1 overflow-y-auto py-4 space-y-2"
                style={{
                  background: theme.chatBg,
                  backgroundImage: CHAT_BACKGROUND,
                  backgroundBlendMode: dark ? 'soft-light' : 'normal',
                  overflowAnchor: 'none',
                }}
              >
                {historyCursor && !loadingThread && (
                  <div className="flex justify-center">
                    <button type="button" className="rounded px-3 py-1.5 text-sm underline"
                      disabled={loadingOlder} onClick={loadOlder}>
                      {loadingOlder ? 'Loading older messages' : 'Load older messages'}
                    </button>
                  </div>
                )}
                {historyError && (
                  <div className="px-4 text-center text-sm" role="alert">
                    {historyError}
                    {!historyCursor && (
                      <button type="button" className="ml-2 underline" onClick={() => {
                        const signal = threadSession.current?.signal
                        if (signal) void loadThread(active.id, signal)
                      }}>
                        Retry
                      </button>
                    )}
                  </div>
                )}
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
                        <Bubble key={message.id} message={message} dark={dark}
                          quoted={message.quoted_message ?? messagesByProviderId.get(message.reply_to_wa_message_id ?? '')}
                          onPreview={() => setMediaGalleryId(message.id)}
                          onReact={canEdit && message.wa_message_id
                            ? (emoji) => reactToMessage(message, emoji) : undefined}
                          onReply={canEdit && message.wa_message_id
                            && windowOpen ? () => {
                              setAttachment(null)
                              setReplyTo(message)
                              composerRef.current?.focus()
                            } : undefined} />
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

              {canEdit && (
                <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
                  style={{ background: theme.panelBg, color: theme.textSecondary }}>
                  <span>{windowOpen
                    ? `Reply window closes ${new Date(windowEnds).toLocaleString()}`
                    : 'Send an approved template to resume this chat'}</span>
                  <button type="button" className="underline" onClick={() => {
                    setComposeError(null)
                    setTemplateContact(active.id)
                  }}>Send template</button>
                </div>
              )}
              {replyTo?.contact_id === activeId && (
                <div className="flex items-center gap-2 px-4 py-2 text-sm" style={{ background: theme.composerBg }}>
                  <div className="min-w-0 flex-1 truncate">Replying to {replyTo.content || replyTo.message_type}</div>
                  <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X size={16} /></button>
                </div>
              )}
              {canEdit && windowOpen && (
                <div className="px-4 py-1 text-sm" style={{ background: theme.composerBg }}>
                  <button type="button" className="underline"
                    onClick={() => setInteractiveDraft({ contactId: active.id, initial: null })}>
                    Add buttons or a list
                  </button>
                  <button type="button" className="ml-3 underline" disabled={uploading}
                    onClick={() => setVoiceContact(active.id)}>Record voice note</button>
                  <button type="button" className="ml-3 underline disabled:opacity-50" disabled={drafting || Boolean(draft.trim())}
                    onClick={() => void generateDraft(active.id)}>{drafting ? 'Drafting' : 'Draft reply with AI'}</button>
                  <label className="ml-3 inline-flex gap-1">
                    <input type="checkbox" checked={enterSends} onChange={(event) => {
                      setEnterSends(event.target.checked)
                      window.localStorage.setItem('whatsapp.enterSends', String(event.target.checked))
                    }} /> Enter sends
                  </label>
                </div>
              )}
              {/* Composer */}
              {canEdit && windowOpen && <div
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
                    onSelect={(reply) => {
                      if (reply.interactive_data) setInteractiveDraft({ contactId: active.id, initial: reply.interactive_data })
                      else setDraft(reply.body)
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
                      if (e.key === 'Enter' && !e.shiftKey && enterSends && !quickOpen && !e.nativeEvent.isComposing) {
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
              </div>}
              {!canEdit && (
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

      <Dialog open={Boolean(voiceContact && voiceContact === activeId)} onOpenChange={(open) => {
        if (!open) setVoiceContact(null)
      }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record voice note</DialogTitle></DialogHeader>
          {voiceContact === activeId && voiceContact && <VoiceRecorder onAttach={(file) => {
            setVoiceContact(null)
            void uploadFile(file, true)
          }} />}
        </DialogContent>
      </Dialog>
      {mediaGalleryId && <MediaGallery messages={threadMessages} selectedId={mediaGalleryId} onSelect={setMediaGalleryId} />}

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
      <Dialog open={Boolean(interactiveDraft && interactiveDraft.contactId === activeId)}
        onOpenChange={(open) => { if (!open) setInteractiveDraft(null) }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>Interactive message</DialogTitle></DialogHeader>
          {interactiveDraft && <InteractiveComposer initial={interactiveDraft.initial} onSend={async (interactive) => {
            const contactId = interactiveDraft.contactId
            const response = await submitMessage({ contactId, interactive })
            const data = await response.json()
            if (activeIdRef.current === contactId) setMessages((prev) => mergeMessages(prev, data.messages || []))
            if (!response.ok) throw new Error(data.error || 'Interactive message could not be sent')
            setInteractiveDraft(null)
            void loadConversations()
          }} />}
        </DialogContent>
      </Dialog>
      <Dialog open={composeOpen || Boolean(templateContact)} onOpenChange={(open) => {
        if (!open && !composeBusy) {
          setComposeOpen(false)
          setTemplateContact(null)
          setComposeError(null)
        }
      }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{templateContact ? 'Send template' : 'New chat'}</DialogTitle>
          </DialogHeader>
          {!templateContact && (
            <>
              <label className="text-sm">
                Search CRM contacts or enter a phone number with country code
                <input className="mt-1 block w-full rounded border bg-background p-2"
                  value={composePhone} onChange={(event) => {
                    setComposeMatches([])
                    setComposePhone(event.target.value)
                  }} />
              </label>
              {composeMatches.length > 0 && (
                <ul>
                  {composeMatches.map((match) => (
                    <li key={match.id}>
                      <button type="button" className="rounded p-2 text-left text-sm hover:bg-muted"
                        onClick={() => {
                          setSelectedConversation(match)
                          setActiveId(match.id)
                          setComposeOpen(false)
                          setComposePhone('')
                        }}>
                        {match.name || contactAddress(match)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {(composeOpen || templateContact) && <TemplateComposer busy={composeBusy} onSend={sendTemplate} />}
          {composeError && <p role="alert" className="text-sm text-destructive">{composeError}</p>}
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

function AttachmentGlyph({ kind }: { kind: AttachmentMedia }) {
  const option = ATTACH_OPTIONS.find((o) => o.kind === kind)
  if (!option) return null
  return <option.icon className="w-5 h-5" style={{ color: option.color }} />
}
