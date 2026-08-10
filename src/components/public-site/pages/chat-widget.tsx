'use client'

import { useState, useEffect, useRef } from 'react'
import { useChat, getBrowserTimezone, type BookingFormPayload } from '@/hooks/useChat'
import { Send, X, Calendar, Loader2, CheckCircle2, Plus, Sparkles } from 'lucide-react'

/**
 * AI Concierge — the chat widget, rendered in the Atelier design language.
 * Quiet, precise chrome: hairline borders, matte surfaces, a single accent.
 * All conversational logic (email gate, self-service booking form) is
 * unchanged.
 */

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

interface ChromeTokens {
  dark: boolean
  accent: string
  headerBg: string
  panelBg: string
  chatBg: string
  text: string
  muted: string
  faint: string
  hairline: string
  serifStack: string
}

function getChrome(isPulse: boolean, primaryColor: string, cardBg: string, textColor: string): ChromeTokens {
  return isPulse
    ? {
        dark: true,
        accent: primaryColor,
        headerBg: '#0D0C0B',
        panelBg: cardBg || '#1A1917',
        chatBg: '#121110',
        text: textColor || '#F2EFE9',
        muted: '#A8A29A',
        faint: '#6E6A63',
        hairline: '#2A2825',
        serifStack: "'Cormorant Garamond', 'Playfair Display', serif",
      }
    : {
        dark: false,
        accent: primaryColor,
        headerBg: '#141310',
        panelBg: cardBg || '#FFFFFF',
        chatBg: '#F6F5F2',
        text: textColor || '#1C1B19',
        muted: '#6B675F',
        faint: '#9B958A',
        hairline: '#E7E4DD',
        serifStack: "'Cormorant Garamond', 'Playfair Display', serif",
      }
}

/* ------------------------------------------------------------------ */
/* Email gate                                                          */
/* ------------------------------------------------------------------ */

function EmailGate({ onEmailSubmit, businessName, chrome }: { onEmailSubmit: (email: string) => void; businessName: string; chrome: ChromeTokens }) {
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
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 28px', textAlign: 'center', flex: 1, background: chrome.panelBg }}>
      <span
        style={{
          width: '44px', height: '44px', borderRadius: '2px', border: `1px solid ${chrome.accent}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '20px',
        }}
      >
        <Sparkles size={18} strokeWidth={1.25} color={chrome.accent} />
      </span>
      <h3 style={{ fontSize: '22px', fontWeight: 500, margin: '0 0 8px 0', color: chrome.text, fontFamily: chrome.serifStack }}>
        The Concierge
      </h3>
      <p style={{ fontSize: '12.5px', color: chrome.muted, margin: '0 0 24px 0', lineHeight: '1.7', maxWidth: '240px' }}>
        Leave your email and our AI assistant will attend to you immediately.
      </p>
      <input
        type="email"
        placeholder="your@email.com"
        value={email}
        onChange={(e) => { setEmail(e.target.value); setError('') }}
        onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
        aria-label="Email address"
        style={{
          width: '100%', maxWidth: '260px', fontSize: '13px', padding: '10px 2px',
          background: 'transparent', color: chrome.text,
          border: 'none', borderBottom: `1px solid ${error ? '#B0655F' : chrome.hairline}`,
          outline: 'none', marginBottom: '10px', boxSizing: 'border-box',
        }}
      />
      {error && <p style={{ fontSize: '11px', color: '#B0655F', margin: '0 0 10px 0' }}>{error}</p>}
      <button
        onClick={handleSubmit}
        style={{
          width: '100%', maxWidth: '260px', padding: '12px 0', borderRadius: '2px',
          border: 'none', background: chrome.dark ? '#F2EFE9' : '#1C1B19',
          color: chrome.dark ? '#121110' : '#FAFAF8', fontSize: '11px',
          fontWeight: 500, letterSpacing: '0.18em', textTransform: 'uppercase', cursor: 'pointer',
          transition: 'background .3s ease, color .3s ease',
        }}
        onMouseEnter={(e) => { e.currentTarget.style.background = chrome.accent; e.currentTarget.style.color = '#fff' }}
        onMouseLeave={(e) => { e.currentTarget.style.background = chrome.dark ? '#F2EFE9' : '#1C1B19'; e.currentTarget.style.color = chrome.dark ? '#121110' : '#FAFAF8' }}
      >
        Continue
      </button>
      <p style={{ fontSize: '10px', color: chrome.faint, margin: '18px 0 0 0', letterSpacing: '0.08em' }}>
        {businessName} · available 24 / 7
      </p>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Booking form — the visitor books their own viewing                 */
/* ------------------------------------------------------------------ */

function BookingForm({ initialEmail, listingTitle, chrome, isSubmitting, serverError, onSubmit, onClose }: {
  initialEmail?: string | null
  listingTitle?: string | null
  chrome: ChromeTokens
  isSubmitting: boolean
  serverError: string
  onSubmit: (payload: BookingFormPayload) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState(initialEmail || '')
  const [phone, setPhone] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [notes, setNotes] = useState(listingTitle ? `Interested in: ${listingTitle}` : '')
  const [localError, setLocalError] = useState('')
  const today = new Date().toISOString().split('T')[0]

  const labelStyle: React.CSSProperties = {
    fontSize: '9.5px', letterSpacing: '0.14em', textTransform: 'uppercase', color: chrome.faint, display: 'block',
  }
  const inputStyle: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', fontSize: '12px', padding: '8px 10px', marginTop: '4px',
    background: 'transparent', color: chrome.text, border: `1px solid ${chrome.hairline}`,
    borderRadius: '2px', outline: 'none',
  }

  function submit() {
    if (!name.trim()) { setLocalError('Please enter your full name'); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setLocalError('Please enter a valid email address'); return }
    if (phone.replace(/\D/g, '').length < 7) { setLocalError('Please enter a valid phone number'); return }
    if (!date) { setLocalError('Please choose a date for the viewing'); return }
    if (!time) { setLocalError('Please choose a time for the viewing'); return }
    if (time.split(':')[1] !== '00') { setLocalError('Viewings are booked on the hour — please pick e.g. 3:00 PM'); return }
    const when = new Date(`${date}T${time}`)
    if (isNaN(when.getTime())) { setLocalError('Please choose a valid date and time'); return }
    if (when.getTime() < Date.now() - 60 * 1000) { setLocalError('Please choose a future date and time'); return }
    setLocalError('')
    onSubmit({
      lead_name: name.trim(),
      lead_email: email.trim(),
      lead_phone: phone.trim(),
      preferred_time: when.toISOString(),
      notes: notes.trim() || undefined,
      timezone: getBrowserTimezone(),
    })
  }

  return (
    <div style={{ padding: '14px', borderRadius: '2px', background: chrome.panelBg, border: `1px solid ${chrome.hairline}`, boxShadow: '0 8px 30px -18px rgba(28,27,25,0.25)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', paddingBottom: '10px', borderBottom: `1px solid ${chrome.hairline}` }}>
        <Calendar size={13} strokeWidth={1.5} color={chrome.accent} />
        <span style={{ flex: 1, fontSize: '11px', fontWeight: 500, letterSpacing: '0.18em', textTransform: 'uppercase', color: chrome.accent }}>
          Book your viewing
        </span>
        <button
          onClick={onClose}
          disabled={isSubmitting}
          aria-label="Close booking form"
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px', color: chrome.faint }}
        >
          <X size={13} strokeWidth={1.5} />
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={labelStyle}>Full name</label>
          <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="John Smith" disabled={isSubmitting} aria-label="Full name" />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={labelStyle}>Email</label>
          <input style={inputStyle} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="john@email.com" disabled={isSubmitting} aria-label="Email" />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={labelStyle}>Phone</label>
          <input style={inputStyle} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 123 4567" disabled={isSubmitting} aria-label="Phone" />
        </div>
        <div>
          <label style={labelStyle}>Date</label>
          <input style={inputStyle} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} disabled={isSubmitting} aria-label="Date" />
        </div>
        <div>
          <label style={labelStyle}>Time (on the hour)</label>
          <input style={inputStyle} type="time" step="3600" value={time} onChange={(e) => setTime(e.target.value)} disabled={isSubmitting} aria-label="Time" />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={labelStyle}>Notes (optional)</label>
          <textarea
            style={{ ...inputStyle, minHeight: '52px', resize: 'vertical' }}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Which property, questions…"
            disabled={isSubmitting}
            aria-label="Notes"
          />
        </div>
      </div>
      {(localError || serverError) && (
        <p style={{ fontSize: '11px', color: '#B0655F', margin: '8px 0 0 0' }}>{localError || serverError}</p>
      )}
      <button
        onClick={submit}
        disabled={isSubmitting}
        style={{
          width: '100%', marginTop: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
          padding: '11px 0', borderRadius: '2px', fontSize: '10.5px', fontWeight: 500, letterSpacing: '0.16em', textTransform: 'uppercase',
          color: chrome.dark ? '#121110' : '#FAFAF8', background: chrome.dark ? '#F2EFE9' : '#1C1B19',
          border: 'none', cursor: isSubmitting ? 'not-allowed' : 'pointer', opacity: isSubmitting ? 0.5 : 1,
        }}
      >
        {isSubmitting ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCircle2 size={13} strokeWidth={1.5} />}
        {isSubmitting ? 'Booking…' : 'Book viewing'}
      </button>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Widget                                                              */
/* ------------------------------------------------------------------ */

interface Props {
  businessName: string
  businessSlug: string
  primaryColor: string
  secondaryColor: string
  isPulse: boolean
  cardBg: string
  textColor: string
  font: string
  defaultOpen?: boolean
  fullPage?: boolean
  agentId?: string | null
  contextListingId?: string | null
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

export default function ChatWidget({ businessName, businessSlug, primaryColor, secondaryColor, isPulse, cardBg, textColor, font, defaultOpen = false, fullPage = false, agentId = null, contextListingId = null }: Props) {
  const [open, setOpen] = useState(fullPage || defaultOpen)
  const [visitorEmail, setVisitorEmail] = useState<string | null>(() => getStoredEmail(businessSlug))
  const [showEmailGate, setShowEmailGate] = useState(false)
  const { messages, isLoading, error, sendMessage, bookingForm, clearBookingForm, clearMessages } = useChat(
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
  const chrome = getChrome(isPulse, primaryColor, cardBg, textColor)

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, bookingForm, bookingError, bookingSuccess])
  useEffect(() => { setBookingError('') }, [messages])

  useEffect(() => {
    if (open && !visitorEmail && !fullPage) setShowEmailGate(true)
  }, [open, visitorEmail, fullPage])

  // Allow any page to open the concierge programmatically
  // (e.g. "Schedule a viewing" on a property page).
  useEffect(() => {
    const onOpen = () => {
      if (!visitorEmail && !fullPage) setShowEmailGate(true)
      setOpen(true)
    }
    window.addEventListener('estatecall-open-chat', onOpen)
    return () => window.removeEventListener('estatecall-open-chat', onOpen)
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

  async function handleBookingSubmit(payload: BookingFormPayload) {
    setBookingSubmitting(true)
    setBookingError('')
    try {
      const res = await fetch('/api/book-appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, business_slug: businessSlug, businessSlug }),
      })
      const body = await res.json()
      if (res.ok) {
        setBookingSuccess(true)
        clearBookingForm()
        setTimeout(() => setBookingSuccess(false), 4000)
      } else {
        setBookingError(body.error || 'Booking failed. Please try again.')
      }
    } catch {
      setBookingError('Network error. Please try again.')
    }
    setBookingSubmitting(false)
  }

  function handleOpen() {
    if (!open) {
      if (!visitorEmail && !fullPage) setShowEmailGate(true)
      setOpen(true)
    } else {
      setOpen(false)
    }
  }

  const showChat = Boolean(visitorEmail) || fullPage

  const launcherBg = chrome.dark ? '#F2EFE9' : '#141310'
  const launcherIcon = chrome.dark ? '#121110' : '#FAFAF8'

  return (
    <div style={fullPage ? { position: 'fixed', inset: 0, zIndex: 2147483647, fontFamily: `'${font}', system-ui, sans-serif` } : { position: 'fixed', bottom: '24px', right: '24px', zIndex: 2147483647, fontFamily: `'${font}', system-ui, sans-serif` }}>
      {!fullPage && (
        <button
          onClick={handleOpen}
          aria-label={open ? 'Close concierge chat' : 'Open concierge chat'}
          style={{
            width: '58px', height: '58px', borderRadius: '50%', cursor: 'pointer',
            background: launcherBg, border: `1px solid ${chrome.accent}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 14px 40px -14px rgba(20,19,16,0.45)',
            transition: 'transform .3s ease, box-shadow .3s ease',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 18px 46px -14px rgba(20,19,16,0.55)' }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 14px 40px -14px rgba(20,19,16,0.45)' }}
        >
          {open ? <X size={20} strokeWidth={1.5} color={launcherIcon} /> : <Sparkles size={20} strokeWidth={1.25} color={launcherIcon} />}
        </button>
      )}

      {open && (
        <div
          className="site-fade-up"
          style={fullPage ? {
            width: '100%', height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column',
            background: chrome.panelBg, border: 'none', borderRadius: 0,
          } : {
            position: 'absolute', bottom: '74px', right: '0', width: '372px', maxWidth: 'calc(100vw - 40px)', height: '560px', maxHeight: 'calc(100vh - 120px)',
            borderRadius: '4px', overflow: 'hidden', display: 'flex', flexDirection: 'column',
            boxShadow: '0 30px 80px -30px rgba(20,19,16,0.45)', background: chrome.panelBg,
            border: `1px solid ${chrome.hairline}`,
          }}
        >
          {/* Header — always matte dark for quiet contrast */}
          <div style={{ padding: '18px 20px', background: chrome.headerBg, display: 'flex', alignItems: 'center', gap: '12px', borderBottom: `1px solid ${chrome.accent}33` }}>
            <span style={{ width: '34px', height: '34px', borderRadius: '2px', border: '1px solid rgba(194,168,120,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Sparkles size={15} strokeWidth={1.25} color="#C2A878" />
            </span>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: '14px', fontWeight: 500, color: '#F2EFE9', margin: 0, fontFamily: chrome.serifStack }}>
                The Concierge
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#9DB08A' }} />
                <span style={{ fontSize: '10px', color: '#8A857C', letterSpacing: '0.14em', textTransform: 'uppercase' }}>
                  {businessName} · Online
                </span>
              </div>
            </div>
            {showChat && messages.length > 0 && (
              <button
                onClick={clearMessages}
                title="New conversation"
                aria-label="Start a new conversation"
                style={{ background: 'transparent', border: '1px solid rgba(242,239,233,0.2)', cursor: 'pointer', padding: '7px', borderRadius: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Plus size={13} strokeWidth={1.5} color="rgba(242,239,233,0.7)" />
              </button>
            )}
            {!fullPage && (
              <button onClick={() => setOpen(false)} aria-label="Close chat" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', borderRadius: '2px' }}>
                <X size={15} strokeWidth={1.5} color="rgba(242,239,233,0.7)" />
              </button>
            )}
          </div>

          {!showChat || (!visitorEmail && !fullPage) ? (
            <EmailGate onEmailSubmit={handleEmailSubmit} businessName={businessName} chrome={chrome} />
          ) : (
            <>
              <div style={{ flex: 1, padding: '18px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: '14px', background: chrome.chatBg }}>
                {/* Greeting */}
                <div style={{ display: 'flex', gap: '10px' }}>
                  <div style={{ width: '26px', height: '26px', borderRadius: '2px', background: chrome.headerBg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Sparkles size={11} strokeWidth={1.25} color="#C2A878" />
                  </div>
                  <div style={{ borderRadius: '2px', borderTopLeftRadius: '0', padding: '10px 14px', maxWidth: '82%', background: chrome.panelBg, border: `1px solid ${chrome.hairline}` }}>
                    <p style={{ fontSize: '12.5px', lineHeight: '1.65', whiteSpace: 'pre-wrap', color: chrome.text, margin: 0 }}>
                      Good day — I&rsquo;m the AI concierge for {businessName}. How may I be of assistance?
                    </p>
                  </div>
                </div>

                {messages.map((msg: { role: string; parts: string }, i: number) => (
                  <div key={i} style={{ display: 'flex', gap: '10px', flexDirection: msg.role === 'user' ? 'row-reverse' : 'row' }}>
                    {msg.role !== 'user' && (
                      <div style={{ width: '26px', height: '26px', borderRadius: '2px', background: chrome.headerBg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Sparkles size={11} strokeWidth={1.25} color="#C2A878" />
                      </div>
                    )}
                    <div
                      style={{
                        borderRadius: '2px', padding: '10px 14px', maxWidth: '82%',
                        ...(msg.role === 'user'
                          ? { borderTopRightRadius: '0', background: chrome.dark ? '#F2EFE9' : '#1C1B19', color: chrome.dark ? '#121110' : '#FAFAF8' }
                          : { borderTopLeftRadius: '0', background: chrome.panelBg, color: chrome.text, border: `1px solid ${chrome.hairline}` }),
                      }}
                    >
                      <p style={{ fontSize: '12.5px', lineHeight: '1.65', whiteSpace: 'pre-wrap', margin: 0 }}>{formatMessage(msg.parts)}</p>
                    </div>
                  </div>
                ))}

                {bookingSuccess && (
                  <div style={{ borderRadius: '2px', padding: '12px 14px', maxWidth: '82%', background: chrome.panelBg, border: `1px solid ${chrome.accent}55` }}>
                    <p style={{ fontSize: '12.5px', color: chrome.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <CheckCircle2 size={14} strokeWidth={1.5} color={chrome.accent} />
                      Your viewing is booked. A confirmation has been sent to your email.
                    </p>
                  </div>
                )}

                {isLoading && (
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <div style={{ width: '26px', height: '26px', borderRadius: '2px', background: chrome.headerBg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Sparkles size={11} strokeWidth={1.25} color="#C2A878" />
                    </div>
                    <div style={{ borderRadius: '2px', padding: '14px 16px', background: chrome.panelBg, border: `1px solid ${chrome.hairline}`, display: 'flex', gap: '6px' }}>
                      {[0, 150, 300].map((d) => (
                        <span key={d} style={{ width: '5px', height: '5px', borderRadius: '50%', background: chrome.accent, animation: `siteDot 1.2s ease ${d}ms infinite` }} />
                      ))}
                    </div>
                  </div>
                )}

                {error && (
                  <div style={{ padding: '10px 14px', borderRadius: '2px', fontSize: '11.5px', background: chrome.panelBg, border: '1px solid #C98B8B', color: '#B0655F' }}>
                    {error}
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              <div style={{ padding: '14px', borderTop: `1px solid ${chrome.hairline}`, background: chrome.panelBg }}>
                {bookingForm ? (
                  <BookingForm
                    initialEmail={visitorEmail}
                    listingTitle={bookingForm.listingTitle}
                    chrome={chrome}
                    isSubmitting={bookingSubmitting}
                    serverError={bookingError}
                    onSubmit={handleBookingSubmit}
                    onClose={() => clearBookingForm()}
                  />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <input
                      style={{ flex: 1, fontSize: '12.5px', padding: '10px 2px', background: 'transparent', borderBottom: `1px solid ${chrome.hairline}`, outline: 'none', color: chrome.text }}
                      placeholder="Write a message…"
                      aria-label="Write a message"
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                      disabled={isLoading}
                    />
                    <button
                      onClick={handleSend}
                      disabled={isLoading || !input.trim()}
                      aria-label="Send message"
                      style={{
                        width: '38px', height: '38px', borderRadius: '2px',
                        border: `1px solid ${chrome.hairline}`, background: input.trim() && !isLoading ? (chrome.dark ? '#F2EFE9' : '#1C1B19') : 'transparent',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                        opacity: isLoading || !input.trim() ? 0.4 : 1, flexShrink: 0, transition: 'background .3s ease, opacity .3s ease',
                      }}
                    >
                      <Send size={14} strokeWidth={1.5} color={input.trim() && !isLoading ? (chrome.dark ? '#121110' : '#FAFAF8') : chrome.muted} />
                    </button>
                  </div>
                )}
                <p style={{ margin: '10px 0 0 0', fontSize: '9.5px', letterSpacing: '0.14em', textTransform: 'uppercase', color: chrome.faint, textAlign: 'center' }}>
                  Powered by AI concierge
                </p>
              </div>
            </>
          )}
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: '@keyframes siteDot { 0%, 80%, 100% { opacity: .25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }' }} />
    </div>
  )
}
