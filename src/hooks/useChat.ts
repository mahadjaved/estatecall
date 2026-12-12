'use client'

import { useState, useCallback, useRef, useEffect } from 'react'

export interface ChatMessage {
  role: 'user' | 'model'
  parts: string
}

export interface BookingData {
  lead_name: string
  lead_email: string
  lead_phone: string
  preferred_time: string
  timezone?: string
  notes?: string
  chat_session_id?: string
}

interface PersistedChat {
  messages: ChatMessage[]
  timestamp: number
}

interface ChatState {
  messages: ChatMessage[]
  isLoading: boolean
  error: string | null
  bookingData: BookingData | null
}

const EXPIRY_MS = 24 * 60 * 60 * 1000

function getStorageKey(slug?: string) {
  return `estatecall_chat_${slug || 'default'}`
}

function loadMessages(slug?: string): ChatMessage[] {
  if (typeof window === 'undefined' || !slug) return []
  try {
    const raw = localStorage.getItem(getStorageKey(slug))
    if (!raw) return []
    const data: PersistedChat = JSON.parse(raw)
    if (Date.now() - data.timestamp > EXPIRY_MS) {
      localStorage.removeItem(getStorageKey(slug))
      return []
    }
    return data.messages || []
  } catch {
    return []
  }
}

function saveMessages(slug: string, messages: ChatMessage[]) {
  if (typeof window === 'undefined') return
  try {
    const data: PersistedChat = { messages, timestamp: Date.now() }
    localStorage.setItem(getStorageKey(slug), JSON.stringify(data))
  } catch { /* storage full or unavailable */ }
}

function parseBookingData(text: string): { cleanText: string; bookingData: BookingData | null } {
  const bookingRegex = /\[BOOKING_DATA\]\s*(\{[\s\S]*?\})\s*\[\/BOOKING_DATA\]/
  const match = text.match(bookingRegex)

  if (match) {
    try {
      const raw = JSON.parse(match[1]) as Record<string, unknown>
      const lead_name = typeof raw.lead_name === 'string' ? raw.lead_name : typeof raw.name === 'string' ? raw.name : typeof raw.fullName === 'string' ? raw.fullName : 'Guest'
      let lead_email = typeof raw.lead_email === 'string' ? raw.lead_email : typeof raw.email === 'string' ? raw.email : ''
      if (lead_email && (
        lead_email.toLowerCase() === 'optional@email.com' ||
        lead_email.toLowerCase() === 'n/a' ||
        lead_email.toLowerCase() === 'none' ||
        lead_email.toLowerCase() === 'null' ||
        !lead_email.includes('@')
      )) {
        lead_email = ''
      }
      let lead_phone = typeof raw.lead_phone === 'string' ? raw.lead_phone : typeof raw.phone === 'string' ? raw.phone : typeof raw.phone_number === 'string' ? raw.phone_number : ''
      if (lead_phone && (
        lead_phone.toLowerCase() === 'customer_phone_captured' ||
        lead_phone.toLowerCase() === 'n/a' ||
        lead_phone.toLowerCase() === 'none' ||
        lead_phone.toLowerCase() === 'null'
      )) {
        lead_phone = ''
      }
      let preferred_time = typeof raw.preferred_time === 'string' ? raw.preferred_time : typeof raw.scheduled_at === 'string' ? raw.scheduled_at : typeof raw.time === 'string' ? raw.time : typeof raw.datetime === 'string' ? raw.datetime : ''

      if (!preferred_time && typeof raw.date === 'string' && typeof raw.time === 'string') {
        try {
          preferred_time = new Date(`${raw.date} ${raw.time}`).toISOString()
        } catch {}
      }

      const cleanText = text.replace(bookingRegex, '').trim()
      if (!lead_name || !preferred_time) {
        return { cleanText, bookingData: null }
      }

      const data: BookingData = {
        lead_name,
        lead_email,
        lead_phone,
        preferred_time,
        notes: typeof raw.notes === 'string' ? raw.notes : typeof raw.description === 'string' ? raw.description : undefined,
      }
      return { cleanText, bookingData: data }
    } catch {
      return { cleanText: text, bookingData: null }
    }
  }
  return { cleanText: text, bookingData: null }
}

function getTimezone(): string | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

function getSessionId(slug?: string) {
  if (typeof window === 'undefined') return ''
  const key = `estatecall_session_v2_${slug || 'default'}`
  let id = sessionStorage.getItem(key)
  if (!id) {
    id = crypto.randomUUID()
    sessionStorage.setItem(key, id)
  }
  return id
}

function logConversation(slug: string, messages: ChatMessage[], visitorEmail?: string) {
  if (typeof window === 'undefined' || !slug || messages.length === 0) return
  const sessionId = getSessionId(slug)
  fetch('/api/chat', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId,
      businessSlug: slug,
      messages: messages.map(m => ({ role: m.role, parts: m.parts })),
      visitorEmail: visitorEmail || null,
    }),
  }).catch(() => {})
}

export function useChat(businessName?: string, businessSlug?: string, visitorEmail?: string, options?: {
  channel?: 'website' | 'widget' | 'whatsapp'
  agentId?: string | null
  contextListingId?: string | null
}) {
  const [state, setState] = useState<ChatState>(() => {
    const saved = loadMessages(businessSlug)
    return {
      messages: saved,
      isLoading: false,
      error: null,
      bookingData: null,
    }
  })
  const messagesRef = useRef<ChatMessage[]>(state.messages)
  const mountedRef = useRef(false)

  useEffect(() => {
    if (mountedRef.current) return
    mountedRef.current = true
    const saved = loadMessages(businessSlug)
    if (saved.length > 0) {
      messagesRef.current = saved
      setState((prev: ChatState) => ({ ...prev, messages: saved }))
    }
  }, [businessSlug])

  useEffect(() => {
    if (businessSlug && state.messages.length > 0) {
      saveMessages(businessSlug, state.messages)
      logConversation(businessSlug, state.messages, visitorEmail)
    }
  }, [state.messages, businessSlug, visitorEmail])

  const sendMessage = useCallback(async (text: string) => {
    const userMsg: ChatMessage = { role: 'user', parts: text }
    messagesRef.current = [...messagesRef.current, userMsg]
    setState((prev: ChatState) => ({
      ...prev,
      messages: [...prev.messages, userMsg],
      isLoading: true,
      error: null,
      bookingData: null,
    }))

    try {
      const sessionId = getSessionId(businessSlug)
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: messagesRef.current,
          businessName,
          businessSlug,
          sessionId,
          visitorEmail,
          timezone: getTimezone(),
          channel: options?.channel || 'website',
          suggestedAgentId: options?.agentId || null,
          contextListingId: options?.contextListingId || null,
        }),
      })

      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || `Server error (${res.status})`)
      }

      const data = await res.json()
      const rawReply = data.text || 'I could not process that request.'
      const { cleanText, bookingData: rawBookingData } = parseBookingData(rawReply)
      const bookingData = rawBookingData ? { ...rawBookingData, timezone: getTimezone(), chat_session_id: sessionId } : null
      const modelMsg: ChatMessage = { role: 'model', parts: cleanText }

      messagesRef.current = [...messagesRef.current, modelMsg]
      setState((prev: ChatState) => ({
        ...prev,
        messages: [...prev.messages, modelMsg],
        isLoading: false,
        bookingData,
      }))
    } catch (err) {
      setState((prev: ChatState) => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Something went wrong',
      }))
    }
  }, [businessName, businessSlug, visitorEmail, options?.channel, options?.agentId, options?.contextListingId])

  const appendVoiceSummary = useCallback((text: string) => {
    const additions: ChatMessage[] = [{ role: 'user', parts: '[Voice call]' }, { role: 'model', parts: text }]
    messagesRef.current = [...messagesRef.current, ...additions]
    setState(prev => ({ ...prev, messages: [...prev.messages, ...additions] }))
  }, [])

  const clearBookingData = useCallback(() => {
    setState((prev: ChatState) => ({ ...prev, bookingData: null }))
  }, [])

  const clearMessages = useCallback(() => {
    messagesRef.current = []
    if (businessSlug && typeof window !== 'undefined') {
      localStorage.removeItem(getStorageKey(businessSlug))
      sessionStorage.removeItem(`estatecall_session_v2_${businessSlug}`)
    }
    setState({ messages: [], isLoading: false, error: null, bookingData: null })
  }, [businessSlug])

  return {
    ...state,
    sendMessage,
    clearMessages,
    clearBookingData,
    appendVoiceSummary,
  }
}

