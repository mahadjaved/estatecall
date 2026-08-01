'use client'

/**
 * Neutral concierge — the widget shown when the built-in website builder is
 * switched off.
 *
 * With the builder on, the widget inherits the site template's design language
 * (Atelier serifs, Noir/Pulse dark chrome, the admin's brand colours) so it
 * feels native to that site. With the builder off there is no template to
 * inherit from, and the previous behaviour was to fall back to Atelier anyway
 * — dropping a serif, sand-coloured panel onto whatever site the realtor
 * actually runs.
 *
 * This variant uses the app's own shadcn components instead: neutral surfaces,
 * standard radii, and the same Button / Input / Avatar / ScrollArea primitives
 * as the dashboard. All conversational logic (email gate, booking
 * confirmation, message send) is identical to the themed widget — only the
 * chrome differs.
 */

import { useState, useEffect, useRef } from 'react'
import { useChat } from '@/hooks/useChat'
import {
  Send,
  X,
  Calendar,
  Loader2,
  CheckCircle2,
  MessageCircle,
  Bot,
  User,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Card, CardContent } from '@/components/ui/card'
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
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-primary/10">
        <MessageCircle className="size-5 text-primary" />
      </span>
      <div className="space-y-1.5">
        <h3 className="text-lg font-semibold">Start a conversation</h3>
        <p className="mx-auto max-w-[260px] text-sm text-muted-foreground">
          Leave your email and our assistant will help you right away.
        </p>
      </div>
      <div className="w-full max-w-[280px] space-y-2">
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
        {error && <p className="text-left text-sm text-destructive">{error}</p>}
        <Button onClick={handleSubmit} className="w-full">
          Continue
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{businessName} · available 24/7</p>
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
    ['Date', date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })],
    ['Time', date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })],
  ]

  return (
    <Card className="max-w-[90%]">
      <CardContent className="space-y-3 p-3">
        <div className="flex items-center gap-2">
          <Calendar className="size-4 text-primary" />
          <span className="text-sm font-medium">Confirm your booking</span>
        </div>
        <Separator />
        <dl className="space-y-1.5">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 text-sm">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="truncate font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex gap-2">
          <Button size="sm" onClick={onConfirm} disabled={isSubmitting} className="flex-1 gap-1.5">
            {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            Confirm
          </Button>
          <Button size="sm" variant="outline" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
        </div>
      </CardContent>
    </Card>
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
  const [visitorEmail, setVisitorEmail] = useState<string | null>(() => getStoredEmail(businessSlug))
  const [showEmailGate, setShowEmailGate] = useState(false)
  const { messages, isLoading, error, sendMessage, bookingData, clearBookingData } = useChat(
    businessName,
    businessSlug,
    visitorEmail || undefined,
    { channel: fullPage ? 'widget' : 'website', agentId, contextListingId }
  )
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
    if (open && !visitorEmail && !fullPage) setShowEmailGate(true)
  }, [open, visitorEmail, fullPage])

  // Any page can open the concierge programmatically, e.g. a
  // "Schedule a viewing" button on a property page.
  useEffect(() => {
    const onOpen = () => {
      if (!visitorEmail && !fullPage) setShowEmailGate(true)
      setOpen(true)
    }
    window.addEventListener('estatecall:open-chat', onOpen)
    return () => window.removeEventListener('estatecall:open-chat', onOpen)
  }, [visitorEmail, fullPage])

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

  const showChat = Boolean(visitorEmail) || fullPage

  const panel = (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {/* Header */}
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <Avatar className="size-8">
          <AvatarFallback className="bg-primary/10 text-primary">
            <Bot className="size-4" />
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{businessName}</p>
          <p className="text-xs text-muted-foreground">AI assistant · replies instantly</p>
        </div>
        {!fullPage && (
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            onClick={() => setOpen(false)}
            aria-label="Close chat"
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      {showEmailGate && !showChat ? (
        <EmailGate onEmailSubmit={handleEmailSubmit} businessName={businessName} />
      ) : (
        <>
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-4 p-4">
              {messages.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-10 text-center">
                  <MessageCircle className="size-8 text-muted-foreground/50" />
                  <p className="text-sm text-muted-foreground">
                    Ask about listings, pricing, or book a viewing.
                  </p>
                </div>
              )}

              {messages.map((message, index) => {
                const isUser = message.role === 'user'
                return (
                  <div
                    key={index}
                    className={cn('flex items-start gap-2', isUser && 'flex-row-reverse')}
                  >
                    <Avatar className="size-7 shrink-0">
                      <AvatarFallback
                        className={cn(
                          'text-xs',
                          isUser ? 'bg-muted' : 'bg-primary/10 text-primary'
                        )}
                      >
                        {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
                      </AvatarFallback>
                    </Avatar>
                    <div
                      className={cn(
                        'max-w-[78%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm leading-relaxed',
                        isUser
                          ? 'rounded-br-sm bg-primary text-primary-foreground'
                          : 'rounded-bl-sm border bg-muted'
                      )}
                    >
                      {formatMessage(message.parts)}
                    </div>
                  </div>
                )
              })}

              {isLoading && (
                <div className="flex items-center gap-2">
                  <Avatar className="size-7 shrink-0">
                    <AvatarFallback className="bg-primary/10 text-primary">
                      <Bot className="size-3.5" />
                    </AvatarFallback>
                  </Avatar>
                  <div className="rounded-lg rounded-bl-sm border bg-muted px-3 py-2.5">
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  </div>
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
                <div className="flex items-center gap-2 rounded-lg border bg-muted px-3 py-2 text-sm">
                  <CheckCircle2 className="size-4 text-[hsl(var(--success))]" />
                  Your viewing is confirmed. Check your email for details.
                </div>
              )}

              {(bookingError || error) && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {bookingError || error}
                </p>
              )}

              <div ref={messagesEndRef} />
            </div>
          </ScrollArea>

          {/* Composer */}
          <div className="flex items-center gap-2 border-t p-3">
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
            />
            <Button
              size="icon"
              onClick={handleSend}
              disabled={!input.trim() || isLoading}
              aria-label="Send message"
              className="shrink-0"
            >
              <Send className="size-4" />
            </Button>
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
        <div className="h-[560px] w-[380px] max-w-[calc(100vw-3rem)] overflow-hidden rounded-xl border bg-background shadow-2xl">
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
