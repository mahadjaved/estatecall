'use client'

/**
 * Neutral concierge — the widget shown when the built-in website builder is
 * switched off.
 *
 * With the builder on, the widget inherits the site template's design language
 * (Atelier serifs, Noir/Pulse dark chrome, the admin's brand colours). With it
 * off there is no template to inherit from, so this variant uses the stock
 * shadcn layout instead: a Card frame, plain title and subtitle, unstyled
 * assistant text, and a bubble only on the visitor's own messages.
 *
 * Deliberately close to shadcn's own chat example — no avatars per row, no
 * gradient header, no coloured status line. Customisation belongs in the
 * widget settings page, not baked in here.
 *
 * All conversational logic (email gate, booking confirmation, message send)
 * is identical to the themed widget; only the chrome differs.
 */

import { useState, useEffect, useRef } from 'react'
import { useChat } from '@/hooks/useChat'
import {
  ArrowUp,
  Calendar,
  CheckCircle2,
  Loader2,
  MessageCircle,
  RotateCcw,
  X,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'

/** Strips the markdown the model sometimes emits; plain text renders better. */
function formatMessage(text: string) {
  return text
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/#{1,6}\s/g, '')
    .replace(/`{1,3}[^`]*`{1,3}/g, (m) => m.replace(/`/g, ''))
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function getEmailStorageKey(slug: string) {
  return `estatecall_chat_email_${slug}`
}

function getStoredEmail(slug: string): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(getEmailStorageKey(slug))
}

function storeEmail(slug: string, email: string) {
  if (typeof window === 'undefined') return
  localStorage.setItem(getEmailStorageKey(slug), email)
}

interface Props {
  businessName: string
  businessSlug: string
  defaultOpen?: boolean
  /** Fills the viewport instead of floating in the corner. */
  fullPage?: boolean
  agentId?: string | null
  contextListingId?: string | null
}

/* ------------------------------------------------------------------ */
/* Email gate                                                          */
/* ------------------------------------------------------------------ */

function EmailGate({
  onEmailSubmit,
  businessName,
}: {
  onEmailSubmit: (email: string) => void
  businessName: string
}) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')

  function handleSubmit() {
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address')
      return
    }
    setError('')
    onEmailSubmit(trimmed)
  }

  return (
    <div className="flex flex-1 flex-col justify-center gap-4 p-6">
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Before we start</p>
        <p className="text-sm text-muted-foreground">
          Leave your email and {businessName} will follow up on anything we
          can&apos;t answer here.
        </p>
      </div>
      <div className="space-y-2">
        <Input
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
          aria-label="Email address"
          aria-invalid={Boolean(error)}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={handleSubmit} className="w-full">
          Continue
        </Button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Booking confirmation                                                */
/* ------------------------------------------------------------------ */

function BookingForm({
  data,
  onConfirm,
  onCancel,
  isSubmitting,
}: {
  data: {
    lead_name: string
    lead_email: string
    lead_phone: string
    preferred_time: string
    notes?: string
  }
  onConfirm: () => void
  onCancel: () => void
  isSubmitting: boolean
}) {
  const date = new Date(data.preferred_time)
  const rows: [string, string][] = [
    ['Name', data.lead_name],
    ['Email', data.lead_email],
    ['Phone', data.lead_phone],
    [
      'Date',
      date.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    ],
    ['Time', date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })],
  ]

  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <Calendar className="size-4 text-muted-foreground" />
        <span className="text-sm font-medium">Confirm your booking</span>
      </div>
      <Separator className="my-3" />
      <dl className="space-y-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 text-sm">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="truncate">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={onConfirm} disabled={isSubmitting} className="flex-1 gap-1.5">
          {isSubmitting ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="size-3.5" />
          )}
          Confirm
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Widget                                                              */
/* ------------------------------------------------------------------ */

export default function ChatWidgetNeutral({
  businessName,
  businessSlug,
  defaultOpen = false,
  fullPage = false,
  agentId = null,
  contextListingId = null,
}: Props) {
  const [open, setOpen] = useState(fullPage || defaultOpen)
  const [visitorEmail, setVisitorEmail] = useState<string | null>(() =>
    getStoredEmail(businessSlug)
  )
  const [showEmailGate, setShowEmailGate] = useState(false)
  const { messages, isLoading, error, sendMessage, bookingData, clearBookingData, clearMessages } =
    useChat(businessName, businessSlug, visitorEmail || undefined, {
      channel: fullPage ? 'widget' : 'website',
      agentId,
      contextListingId,
    })
  const [input, setInput] = useState('')
  const [bookingSuccess, setBookingSuccess] = useState(false)
  const [bookingSubmitting, setBookingSubmitting] = useState(false)
  const [bookingError, setBookingError] = useState('')
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, bookingData, bookingError, bookingSuccess])

  useEffect(() => setBookingError(''), [messages])

  useEffect(() => {
    if (open && !visitorEmail) setShowEmailGate(true)
  }, [open, visitorEmail])

  // Any page can open the concierge programmatically, e.g. a
  // "Schedule a viewing" button on a property page.
  useEffect(() => {
    const onOpen = () => {
      if (!visitorEmail) setShowEmailGate(true)
      setOpen(true)
    }
    window.addEventListener('estatecall:open-chat', onOpen)
    return () => window.removeEventListener('estatecall:open-chat', onOpen)
  }, [visitorEmail])

  function handleEmailSubmit(email: string) {
    storeEmail(businessSlug, email)
    setVisitorEmail(email)
    setShowEmailGate(false)
  }

  function handleSend() {
    if (!input.trim() || isLoading) return
    setBookingError('')
    sendMessage(input.trim())
    setInput('')
  }

  async function handleBookingConfirm() {
    if (!bookingData) return
    setBookingSubmitting(true)
    setBookingError('')
    try {
      const res = await fetch('/api/book-appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bookingData),
      })
      const body = await res.json()
      if (res.ok) {
        setBookingSuccess(true)
        clearBookingData()
        setTimeout(() => setBookingSuccess(false), 3500)
      } else {
        setBookingError(body.error || 'Booking failed. Please try again.')
      }
    } catch {
      setBookingError('Network error. Please try again.')
    }
    setBookingSubmitting(false)
  }

  const showChat = Boolean(visitorEmail)

  const panel = (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {/* Header — plain title and subtitle, matching the stock example. */}
      <div className="flex items-start justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{businessName}</p>
          <p className="text-sm text-muted-foreground">How can I help you today?</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {showChat && messages.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={clearMessages}
              aria-label="Start a new chat"
            >
              <RotateCcw className="size-4" />
            </Button>
          )}
          {!fullPage && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>
      <Separator />

      {showEmailGate && !showChat ? (
        <EmailGate onEmailSubmit={handleEmailSubmit} businessName={businessName} />
      ) : (
        <>
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-4 p-4">
              {messages.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Ask about listings, pricing, or book a viewing.
                </p>
              )}

              {messages.map((message, index) => {
                const isUser = message.role === 'user'
                // Assistant replies render as plain text and the visitor's own
                // messages get a bubble — the stock treatment. A bubble on both
                // sides makes a long AI answer read as a wall of colour.
                return isUser ? (
                  <div key={index} className="flex justify-end">
                    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-muted px-3 py-2 text-sm leading-relaxed">
                      {formatMessage(message.parts)}
                    </div>
                  </div>
                ) : (
                  <p
                    key={index}
                    className="whitespace-pre-wrap break-words text-sm leading-relaxed"
                  >
                    {formatMessage(message.parts)}
                  </p>
                )
              })}

              {isLoading && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Thinking…
                </div>
              )}

              {bookingData && (
                <BookingForm
                  data={bookingData}
                  onConfirm={handleBookingConfirm}
                  onCancel={clearBookingData}
                  isSubmitting={bookingSubmitting}
                />
              )}

              {bookingSuccess && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="size-4 text-[hsl(var(--success))]" />
                  Your viewing is confirmed. Check your email for details.
                </p>
              )}

              {(bookingError || error) && (
                <p className="text-sm text-destructive">{bookingError || error}</p>
              )}

              <div ref={messagesEndRef} />
            </div>
          </ScrollArea>

          {/* Composer */}
          <div className="p-3">
            <div className="flex items-center gap-2 rounded-lg border p-1.5">
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                placeholder="Type a message…"
                aria-label="Message"
                disabled={isLoading}
                className="h-8 border-0 bg-transparent px-2 shadow-none focus-visible:ring-0"
              />
              <Button
                size="icon"
                onClick={handleSend}
                disabled={!input.trim() || isLoading}
                aria-label="Send message"
                className="size-8 shrink-0 rounded-full"
              >
                <ArrowUp className="size-4" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  )

  if (fullPage) {
    return <div className="fixed inset-0 z-[2147483647]">{panel}</div>
  }

  return (
    <div className="fixed bottom-6 right-6 z-[2147483647]">
      {open ? (
        <div className="h-[560px] w-[380px] max-w-[calc(100vw-3rem)] overflow-hidden rounded-xl border bg-background shadow-lg">
          {panel}
        </div>
      ) : (
        <Button
          size="icon"
          onClick={() => {
            if (!visitorEmail) setShowEmailGate(true)
            setOpen(true)
          }}
          className="size-14 rounded-full shadow-lg"
          aria-label={`Chat with ${businessName}`}
        >
          <MessageCircle className="size-6" />
        </Button>
      )}
    </div>
  )
}
