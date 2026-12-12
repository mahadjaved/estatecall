'use client'

import { DashboardSkeleton, LoadingRows, LoadingThread } from '@/components/dashboard-skeleton'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useTheme } from 'next-themes'
import {
  AlertTriangle,
  BotOff,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Mic,
  Trash2,
  SlidersHorizontal,
  Search,
  Send,
  Settings,
  Video,
  X,
  Clock3,
  CalendarPlus,
} from 'lucide-react'
import { Suspense } from 'react'
import { FlowReturn } from '@/components/crm/flow-mode/flow-return'
import { useWorkingDraft } from '@/components/crm/flow-mode/use-working-draft'
import { isDefiniteSendFailure, messageFromDraft, type WorkingAttachment } from '@/lib/crm/flow-mode/drafts'
import { AppointmentDialog } from '../calendar/appointment-dialog'
import { createClient } from '@/lib/supabase/client'
import SettingsPanel from './settings-panel'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { InboxHeader } from './inbox-header'
import QuickReplyPicker from './quick-replies'
import type { InteractiveMessage } from '@/lib/whatsapp/interactive'
import type { TemplateSelection } from './template-composer'
import { customerWindowEnds } from '@/lib/whatsapp/templates'
import {
  Avatar,
  Bubble,
  CHAT_BACKGROUND,
  MessageTicks,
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

/** Grow the composer with its content, capped so it never dominates the pane. */
function mergeMessages(first: Message[], second: Message[]) {
  const byId = new Map(first.map((message) => [message.id, message]))
  for (const message of second) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) =>
    Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id)
  )
}

async function submitMessage(body: Record<string, unknown>, requestId = crypto.randomUUID()) {
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, requestId }),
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

const ContactSidebar = dynamic(() => import('./contact-sidebar'))
const VoiceRecorder = dynamic(() => import('./voice-recorder'))
const MediaGallery = dynamic(() => import('./media-gallery'))
const InteractiveComposer = dynamic(() => import('./interactive-composer'))
const TemplateComposer = dynamic(() => import('./template-composer'))

export default function WhatsAppPage() {
  const confirmTransfer = useConfirm()
  const { businessId, canEdit, isOwner } = useModuleAccess('whatsapp')
  const [bookingContact, setBookingContact] = useState<Conversation | null>(null)
  const bookViewingRef = useRef<HTMLButtonElement>(null)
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
  const listCursorRef = useRef<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loadingThread, setLoadingThread] = useState(false)
  const [voiceContact, setVoiceContact] = useState<string | null>(null)
  const [mediaGalleryId, setMediaGalleryId] = useState<string | null>(null)
  const [historyCursor, setHistoryCursor] = useState<string | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [unseenArrival, setUnseenArrival] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const threadSession = useRef<AbortController | null>(null)
  const followLatest = useRef(true)
  const scrollAnchor = useRef<{ height: number; top: number } | null>(null)

  const [search, setSearch] = useState('')
  const working = useWorkingDraft(activeId, canEdit)
  const { text: draft, attachment, replyTo, pendingId } = working.value
  const setDraft = (text: string | ((current: string) => string)) =>
    working.update((value) => ({ text: (typeof text === 'function' ? text(value.text) : text).slice(0, 4096) }))
  const setReplyTo = (message: Message | null) => working.update({ replyTo: message ? {
    id: message.id, contact_id: message.contact_id, content: (message.content || '').slice(0, 2000),
    sender: message.sender, message_type: message.message_type,
  } : null })
  const setAttachment = (attachment: WorkingAttachment | null) => working.update({ attachment })
  const sendLock = useRef(false)
  const [drafting, setDrafting] = useState(false)
  const [enterSends, setEnterSends] = useState(true)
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
  const [tagFilters, setTagFilters] = useState<string[]>([])
  const [companyFilter, setCompanyFilter] = useState('')
  const [companyOpen, setCompanyOpen] = useState(false)
  const [allTags, setAllTags] = useState<Tag[]>([])
  const [assignmentFilter, setAssignmentFilter] = useState<string | null>(null)
  const [salesAgents, setSalesAgents] = useState<Array<{ user_id: string; full_name: string }>>([])
  const [transferring, setTransferring] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const detailsRef = useRef<HTMLButtonElement>(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)')
    const update = () => setWide(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const [quickOpen, setQuickOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [clearing, setClearing] = useState(false)

  // Attachments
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
  useEffect(() => {
    if (!activeId) return
    const url = new URL(window.location.href)
    if (url.searchParams.get('contact')===activeId) return
    url.searchParams.set('contact',activeId)
    window.history.replaceState(null,'',url)
  },[activeId])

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

  const listFilters = useMemo(() => {
    const params = new URLSearchParams({ search, status: filter, company: companyFilter, assignment: assignmentFilter ?? '' })
    for (const tag of tagFilters) params.append('tag', tag)
    return params.toString()
  }, [search, filter, companyFilter, tagFilters, assignmentFilter])
  const currentListFilters = useRef(listFilters)
  currentListFilters.current = listFilters

  const loadConversations = useCallback(async (more = false, filters = currentListFilters.current) => {
    if (listRequest.current || (more && !listCursorRef.current)) return
    const controller = new AbortController()
    listRequest.current = controller
    setLoadingList(true)
    setListError(false)
    try {
      const params = new URLSearchParams(filters)
      const rows: Conversation[] = []
      let cursor = more ? listCursorRef.current : null
      const pages = more ? 1 : listDepth.current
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
      if (more) listDepth.current += 1
      listCursorRef.current = cursor
      setConversations(previous => [...new Map([...(more ? previous : []), ...rows].map(row => [row.id, row])).values()])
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
    listCursorRef.current = null
    setListCursor(null)
    setConversations([])
    setLoadingList(true)
    setListError(false)
    const timer = setTimeout(() => { void loadConversations(false, listFilters) }, 200)
    return () => {
      clearTimeout(timer)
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
      if ([401, 403, 404].includes(res.status)) {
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
    ;(async () => {
      await Promise.all([loadConfig(), loadTags(), loadSalesAgents()])
      setLoading(false)
    })()
  }, [loadConfig, loadTags, loadSalesAgents])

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
    setUnseenArrival(false)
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
    const queue = params.get('status')
    if (queue && ['all', 'unread', 'waiting', 'expiring', 'unassigned', 'open', 'pending', 'closed'].includes(queue)) {
      setFilter(queue as InboxFilter)
    }
    const assignment = params.get('assignment')
    if (assignment) setAssignmentFilter(assignment)
    const company = params.get('company')
    if (company) {
      setCompanyFilter(company)
      setCompanyOpen(true)
    }
    setTagFilters(params.getAll('tag').slice(0, 50))
    if (params.has('search')) setSearch(params.get('search') ?? '')
    const contactId = params.get('contact')
    if (contactId) {
      setActiveId(contactId)
    }
  }, [])

  useEffect(() => {
    const businessId = config?.business_id
    if (!businessId) return
    const supabase = createClient()
    const controller = new AbortController()
    const changed = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false
    let connected = false
    let lastRecovery = 0

    const refreshThread = () => {
      const id = activeIdRef.current
      const signal = threadSession.current?.signal
      if (id && signal) void loadThread(id, signal, true)
    }
    const recover = () => {
      if (document.hidden) return
      lastRecovery = Date.now()
      changed.clear()
      void loadConversations()
      refreshThread()
    }
    const queue = (id?: string) => {
      if (id) changed.add(id)
      if (timer || inFlight || !changed.size || controller.signal.aborted) return
      timer = setTimeout(async () => {
        timer = undefined
        if (document.hidden || controller.signal.aborted) return
        if (listRequest.current) {
          queue()
          return
        }
        const ids = [...changed]
        changed.clear()
        if (ids.length > 8) {
          recover()
          return
        }
        const filters = currentListFilters.current
        const params = new URLSearchParams(filters)
        for (const id of ids) params.append('contact', id)
        inFlight = true
        try {
          const response = await fetch(`/api/whatsapp/conversations?${params}`, { signal: controller.signal })
          if (!response.ok) throw new Error('Could not refresh chats')
          const { conversations: rows } = await response.json() as { conversations: Conversation[] }
          if (controller.signal.aborted || filters !== currentListFilters.current) return
          setConversations(previous => [...previous.filter(row => !ids.includes(row.id)), ...rows]
            .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? '') || b.id.localeCompare(a.id)))
          const active = activeIdRef.current
          const selected = rows.find(row => row.id === active)
          if (selected) setSelectedConversation(selected)
          if (active && ids.includes(active) && !selected) refreshThread()
        } catch {
          if (!controller.signal.aborted) recover()
        } finally {
          inFlight = false
          queue()
        }
      }, 250)
    }

    const channel = supabase?.channel(`whatsapp-inbox-${businessId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `business_id=eq.${businessId}` },
        (payload: { new: Record<string, unknown> }) => {
          const message = payload.new as unknown as Message
          if (message.contact_id === activeIdRef.current) {
            setMessages((prev) => mergeMessages(prev, [message]))
          }
          queue(message.contact_id)
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `business_id=eq.${businessId}` },
        (payload: { new: Record<string, unknown> }) => {
          const message = payload.new as unknown as Message
          setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, ...message } : m)))
          queue(message.contact_id)
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contacts', filter: `business_id=eq.${businessId}` },
        (payload: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => {
          const row = payload.eventType === 'DELETE' ? payload.old : payload.new
          if (typeof row.id === 'string') queue(row.id)
        }
      )
      .subscribe((status: string) => {
        connected = status === 'SUBSCRIBED'
        if (connected) recover()
      })

    const poll = setInterval(() => {
      if (!connected || Date.now() - lastRecovery >= 60_000) recover()
    }, 15_000)
    window.addEventListener('focus', recover)
    window.addEventListener('online', recover)
    document.addEventListener('visibilitychange', recover)
    return () => {
      controller.abort()
      clearTimeout(timer)
      clearInterval(poll)
      window.removeEventListener('focus', recover)
      window.removeEventListener('online', recover)
      document.removeEventListener('visibilitychange', recover)
      if (channel) void supabase.removeChannel(channel)
    }
  }, [config?.business_id, loadConversations, loadThread])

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
    const expiry = setTimeout(() => setClock(Date.now()), windowEnds - now)
    const warning = setTimeout(() => setClock(Date.now()), Math.max(0, windowEnds - now - 30 * 60 * 1000))
    return () => {
      clearTimeout(expiry)
      clearTimeout(warning)
    }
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

  useEffect(() => { setQuickOpen(false); setSendError(null) }, [activeId])

  const sendMessage = async () => {
    if ((!draft.trim() && !attachment) || !activeId || !working.ready || sendLock.current) return
    if (!pendingId && customerWindowEnds(active?.last_inbound_at) <= Date.now()) {
      setSendError('Use an approved template to start or resume this chat.')
      return
    }
    const contactId = activeId
    sendLock.current=true
    setSending(true)
    setSendError(null)
    const showError = (message: string) => { if (activeIdRef.current===contactId) setSendError(message) }
    try {
      const frozen = await working.beginSend(contactId)
      if (!frozen?.pendingId) {
        showError('Could not save the draft before sending. Retry.')
        return
      }
      const requestId = frozen.pendingId
      if (pendingId) {
        const check = await fetch('/api/crm/drafts/' + contactId + '?attempt=' + requestId, { cache:'no-store' })
        if (!check.ok) throw new Error('Could not verify the previous send. Retry the status check.')
        const receipt = await check.json()
        if (receipt.claimed) {
          if (receipt.status===200) {
            if (!await working.finishSend(contactId,requestId,true)) showError('Message sent. Reload the saved draft to continue.')
            const signal=threadSession.current?.signal
            if (signal && activeIdRef.current===contactId) void loadThread(contactId,signal,true)
          } else if (receipt.status===502) {
            await working.finishSend(contactId,requestId,false)
            showError('The previous send failed. Your draft is available to retry.')
          } else showError('Delivery is still uncertain. Check the thread before clearing this draft.')
          return
        }
      }
      const response = await submitMessage(messageFromDraft(contactId,frozen),requestId)
      const data = await response.json()
      if (activeIdRef.current===contactId && data.messages?.length) setMessages((rows)=>mergeMessages(rows,data.messages))
      if (response.ok) {
        if (!await working.finishSend(contactId,requestId,true)) showError('Message sent. Reload the saved draft to continue.')
        followLatest.current=true
      } else {
        if (isDefiniteSendFailure(response.status,data.deliveryUnknown)) await working.finishSend(contactId,requestId,false)
        showError(data.error || 'Could not confirm the send. Check delivery before retrying.')
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Could not confirm the send. Check delivery.')
    } finally {
      sendLock.current=false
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
    const response = await fetch(`/api/crm/contacts/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }).catch(() => null)
    if (response?.ok) patchConversation(conversation.id, { status, system_tag })
    else addToast({ title: 'Could not update conversation status', type: 'error', variant: 'compact' })
  }

  const toggleBot = async (conversation: Conversation) => {
    const next = conversation.bot_status === 'active' ? 'paused' : 'active'
    const response = await fetch(`/api/whatsapp/conversations/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bot_status: next }),
    }).catch(() => null)
    if (!response?.ok) {
      addToast({ title: 'Could not update automation', type: 'error', variant: 'compact' })
      return
    }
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
      const agent = salesAgents.find((item) => item.user_id === userId)
      const confirmed = await confirmTransfer({
        title: `Transfer chat to ${agent?.full_name || 'this agent'}?`,
        description: conversation.lead_id
          ? 'The chat will move to this agent. The linked client will also move if the agent has Full Access to Clients.'
          : 'This change assigns the WhatsApp conversation.',
        confirmLabel: 'Transfer chat',
      })
      if (!confirmed) return
      const response = await fetch(`/api/whatsapp/conversations/${conversation.id}/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assigned_to: userId }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not transfer chat')
      patchConversation(conversation.id, {
        assigned_to: userId,
        assignee: { user_id: userId, full_name: agent?.full_name || 'Sales Agent' },
        status: 'pending',
        bot_status: 'paused',
        system_tag: { key: `agent:${userId}`, label: agent?.full_name || 'Sales Agent', color: '#7c3aed' },
      })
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
  const messagesByProviderId = useMemo(() => new Map(threadMessages.filter(message => message.wa_message_id)
    .map(message => [message.wa_message_id, message])), [threadMessages])

  if (loading) return <DashboardSkeleton pathname="/admin/whatsapp" />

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

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {([['all', 'All'], ['unread', 'Unread'], ['waiting', 'Awaiting reply']] as const).map(([value, label]) => (
                <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}
                  className="rounded-full px-2.5 py-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground hover:bg-black/5">
                  {label}
                </button>
              ))}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="Filter conversations" className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs hover:bg-black/5">
                    <SlidersHorizontal className="size-3.5" /> Filters
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-[65dvh] overflow-y-auto">
                  {([['expiring', 'Window expiring'], ['unassigned', 'Unassigned'], ['open', 'Open'], ['pending', 'In progress'], ['closed', 'Closed']] as const).map(([value, label]) => (
                    <DropdownMenuCheckboxItem key={value} checked={filter === value}
                      onCheckedChange={checked => setFilter(checked ? value : 'all')}>{label}</DropdownMenuCheckboxItem>
                  ))}
                  {salesAgents.map(agent => (
                    <DropdownMenuCheckboxItem key={agent.user_id} checked={assignmentFilter === `agent:${agent.user_id}`}
                      onCheckedChange={checked => setAssignmentFilter(checked ? `agent:${agent.user_id}` : null)}>
                      Assigned to {agent.full_name}
                    </DropdownMenuCheckboxItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setCompanyOpen(true)}>Filter by company</DropdownMenuItem>
                  {allTags.map(tag => <DropdownMenuCheckboxItem key={tag.id} checked={tagFilters.includes(tag.id)}
                    onSelect={event => event.preventDefault()}
                    onCheckedChange={checked => setTagFilters(current => checked ? [...current, tag.id].slice(0, 50) : current.filter(id => id !== tag.id))}>
                    {tag.name}
                  </DropdownMenuCheckboxItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
              {(companyOpen || tagFilters.length > 0 || assignmentFilter || !['all', 'unread', 'waiting'].includes(filter)) &&
                <button type="button" className="rounded-full px-2 py-1 text-xs underline" onClick={() => {
                  setCompanyOpen(false)
                  setCompanyFilter('')
                  setTagFilters([])
                  setAssignmentFilter(null)
                  setFilter('all')
                }}>Clear filters</button>}
            </div>
            {companyOpen && <input aria-label="Exact company name" value={companyFilter}
              placeholder="Exact company name" onChange={event => setCompanyFilter(event.target.value)}
              className="mt-2 w-full rounded-md border bg-transparent px-2 py-1 text-xs" />}
            <div className="flex flex-wrap gap-1 text-xs">
              {!['all', 'unread', 'waiting'].includes(filter) && <span className="mt-1 rounded-full bg-muted px-2 py-1">
                {filter === 'pending' ? 'In progress' : filter === 'expiring' ? 'Window expiring' : filter}
              </span>}
              {assignmentFilter && <span className="mt-1 rounded-full bg-muted px-2 py-1">
                {salesAgents.find(agent => `agent:${agent.user_id}` === assignmentFilter)?.full_name || 'Assigned'}
              </span>}
              {allTags.filter(tag => tagFilters.includes(tag.id)).map(tag => (
                <button type="button" key={tag.id} aria-label={`Remove ${tag.name} filter`} className="mt-1 rounded-full bg-muted px-2 py-1"
                  onClick={() => setTagFilters(current => current.filter(id => id !== tag.id))}>{tag.name} ×</button>
              ))}
            </div>
          </div>

          {/* Conversation rows */}
          <div ref={chatListRef} className="flex-1 overflow-y-auto">
            {loadingList && filtered.length === 0 ? (
              <LoadingRows label="Loading conversations…" avatars />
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
                  onClick={() => void loadConversations(!listError)}>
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
              <InboxHeader conversation={active} theme={theme} canEdit={canEdit}
                agents={isOwner && canEdit ? salesAgents : undefined} transferring={transferring}
                detailsOpen={sidebarOpen} detailsRef={detailsRef}
                onDetails={() => setSidebarOpen(open => !open)} onBack={() => setActiveId(null)}
                onStatus={status => void setStatus(active, status)}
                onTransfer={agentId => void transferChat(active, agentId)}
                onBot={() => void toggleBot(active)} onClear={() => setClearConfirmOpen(true)}
                onRefresh={() => {
                  const signal = threadSession.current?.signal
                  if (signal) void loadThread(active.id, signal, true)
                }} />

              {canEdit && businessId && (
                <div className="flex shrink-0 justify-end border-b px-3 py-1.5" style={{ borderColor: theme.border }}>
                  <button ref={bookViewingRef} type="button"
                    className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium hover:bg-primary/10"
                    style={{ color: theme.text }} onClick={() => setBookingContact(active)}>
                    <CalendarPlus className="size-4" /> Book viewing
                  </button>
                </div>
              )}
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
                  if (followLatest.current) setUnseenArrival(false)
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
                  <LoadingThread />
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

              {unseenArrival && <button type="button" className="mx-auto my-1 rounded-full bg-primary px-3 py-1 text-xs text-primary-foreground"
                onClick={() => {
                  const viewport = threadViewport.current
                  if (viewport) viewport.scrollTop = viewport.scrollHeight
                  followLatest.current = true
                  setUnseenArrival(false)
                }}>Jump to new messages</button>}

              <div className="flex flex-wrap items-center gap-2 px-4 py-1 text-xs text-muted-foreground">
                <Suspense fallback={null}><FlowReturn beforeReturn={working.flush} /></Suspense>
                {canEdit && working.status==='loading' && <span role="status">Restoring draft…</span>}
                {canEdit && working.status==='saving' && <span role="status">Saving draft…</span>}
                {canEdit && working.status==='saved' && draft.trim() && <span role="status">Draft saved</span>}
                {(working.status==='conflict' || working.status==='error') && <span role="alert">
                  {working.status==='conflict' ? 'This draft changed in another tab.' : 'Draft could not be saved or restored.'}
                  <button type="button" className="ml-2 underline" onClick={() => void (working.status==='error' && working.loaded?working.flush():working.reload())}>
                    {working.status==='conflict' || !working.loaded ? 'Reload saved draft' : 'Retry save'}
                  </button>
                </span>}
                {pendingId && <div className="flex flex-wrap gap-2">
                  <button type="button" className="underline" disabled={sending} onClick={()=>void sendMessage()}>Check pending send</button>
                  <button type="button" className="underline" disabled={sending} onClick={async()=>{
                    if (await confirmTransfer({title:'Clear the pending draft?',description:'Check the thread for the message first. Clearing the draft does not resend it.',confirmLabel:'Clear draft'})) {
                      await working.finishSend(active.id,pendingId,true)
                      setSendError(null)
                    }
                  }}>Clear after checking thread</button>
                </div>}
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
                  {attachment.kind === 'image' && attachment.url ? (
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
                  <button onClick={() => setAttachment(null)} title="Remove attachment" disabled={!working.ready || Boolean(pendingId)}>
                    <X className="w-4 h-4" style={{ color: theme.textSecondary }} />
                  </button>
                </div>
              )}

              {canEdit && (!windowOpen || windowEnds - clock < 30 * 60 * 1000) && (
                <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
                  style={{ background: theme.panelBg, color: theme.textSecondary }}>
                  <span>{windowOpen ? 'Reply window is closing soon' : 'Reply window closed'}</span>
                  {!windowOpen && <button type="button" className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground"
                    onClick={() => {
                      setComposeError(null)
                      setTemplateContact(active.id)
                    }}>Send approved template</button>}
                </div>
              )}
              {replyTo?.contact_id === activeId && (
                <div className="flex items-center gap-2 px-4 py-2 text-sm" style={{ background: theme.composerBg }}>
                  <div className="min-w-0 flex-1 border-l-2 border-primary pl-2">
                    <p className="text-xs font-semibold">{isOutgoing(replyTo.sender) ? 'You' : active.name || contactAddress(active)}</p>
                    <p className="truncate">{replyTo.content || replyTo.message_type}</p>
                  </div>
                  <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" disabled={!working.ready || Boolean(pendingId)}><X size={16} /></button>
                </div>
              )}
              {/* Composer */}
              {canEdit && windowOpen && <div
                ref={composerRowRef}
                className="shrink-0 flex items-end gap-1.5 px-2 py-2 sm:px-4"
                style={{ background: theme.composerBg }}
              >
                <div className="relative shrink-0">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" aria-label="Attachments and reply tools" disabled={uploading || !working.ready || Boolean(pendingId)}
                        className="grid size-10 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
                        style={{ color: theme.textSecondary }}>
                        {uploading ? <Loader2 className="size-5 animate-spin" /> : <Paperclip className="size-5" />}
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" side="top">
                      {ATTACH_OPTIONS.map(option => <DropdownMenuItem key={option.kind} onSelect={() => pickFile(option.kind)}>
                        <option.icon className="mr-2 size-4" /> {option.label}
                      </DropdownMenuItem>)}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setQuickOpen(true)}>Quick replies</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setInteractiveDraft({ contactId: active.id, initial: null })}>Add buttons or a list</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => {
                        setComposeError(null)
                        setTemplateContact(active.id)
                      }}>Send template</DropdownMenuItem>
                      <DropdownMenuItem disabled={drafting || Boolean(draft.trim())} onSelect={() => void generateDraft(active.id)}>
                        {drafting ? 'Drafting…' : 'Draft with AI'}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuCheckboxItem checked={enterSends} onCheckedChange={checked => {
                        setEnterSends(checked)
                        window.localStorage.setItem('whatsapp.enterSends', String(checked))
                      }}>Enter sends on desktop</DropdownMenuCheckboxItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <QuickReplyPicker
                    open={quickOpen}
                    filter={draft.startsWith('/') ? draft : ''}
                    onSelect={reply => {
                      if (reply.interactive_data) setInteractiveDraft({ contactId: active.id, initial: reply.interactive_data })
                      else setDraft(draft.startsWith('/') || !draft.trim() ? reply.body : `${draft}\n${reply.body}`)
                      setQuickOpen(false)
                      composerRef.current?.focus()
                    }}
                    onClose={() => setQuickOpen(false)}
                  />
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
                    maxLength={4096}
                    disabled={!working.ready || Boolean(pendingId)}
                    onChange={(e) => {
                      setDraft(e.target.value)
                      if (e.target.value.startsWith('/')) setQuickOpen(true)
                      autoGrow(e.target)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && enterSends && window.matchMedia('(hover: hover) and (pointer: fine)').matches && !quickOpen && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        sendMessage()
                      }
                    }}
                  />
                </div>

                <button type="button"
                  onClick={draft.trim() || attachment ? sendMessage : () => setVoiceContact(active.id)}
                  disabled={sending || uploading || !working.ready || Boolean(pendingId)}
                  aria-label={draft.trim() || attachment ? 'Send message' : 'Record voice note'}
                  title={draft.trim() || attachment ? 'Send message' : 'Record voice note'}
                  className="grid size-10 shrink-0 place-items-center rounded-full transition-opacity hover:bg-black/5 disabled:opacity-40 dark:hover:bg-white/10"
                  style={{ color: theme.textSecondary }}>
                  {sending ? <Loader2 className="size-5 animate-spin" /> : draft.trim() || attachment ? <Send className="size-5" /> : <Mic className="size-5" />}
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
        {active && sidebarOpen && wide && (
          <aside aria-label="Contact details"
            className="hidden lg:flex w-[320px] shrink-0 flex-col overflow-hidden"
            style={{ background: theme.panelBg, borderLeft: `1px solid ${theme.border}` }}
          >
            <ContactSidebar
              key={active.id}
              conversation={active}
              readOnly={!canEdit}
              onClose={() => {
                setSidebarOpen(false)
                detailsRef.current?.focus()
              }}
              onUpdated={(patch) => patchConversation(active.id, patch)}
            />
          </aside>
        )}
      </div>

      {active && !wide && <Dialog open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <DialogContent className="h-[85dvh] w-[calc(100%-1rem)] max-w-md overflow-hidden p-0 [&>button]:hidden"
          onCloseAutoFocus={event => {
            event.preventDefault()
            detailsRef.current?.focus()
          }}>
          <DialogTitle className="sr-only">Contact details</DialogTitle>
          <ContactSidebar key={active.id} conversation={active} readOnly={!canEdit}
            onClose={() => setSidebarOpen(false)} onUpdated={patch => patchConversation(active.id, patch)} />
        </DialogContent>
      </Dialog>}

      {businessId && bookingContact && bookingContact.id === activeId && (
        <AppointmentDialog
          businessId={businessId}
          origin="whatsapp"
          contact={{ id: bookingContact.id, name: bookingContact.name || contactAddress(bookingContact), email: bookingContact.email, phone: bookingContact.phone_number }}
          canEdit={canEdit}
          restoreFocus={() => bookViewingRef.current?.focus()}
          onClose={() => setBookingContact(null)}
          onSaved={() => setBookingContact(null)}
        />
      )}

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
