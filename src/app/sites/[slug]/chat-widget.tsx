'use client'

import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useChat } from '@/hooks/useChat'
import { Send, MessageCircle, X, Calendar, Loader2, CheckCircle2, Plus } from 'lucide-react'
import type { Business, Website } from '@/types'

function formatMessage(text: string) {
  return text.replace(/\*\*/g, '').replace(/\*/g, '').replace(/#{1,6}\s/g, '').replace(/`{1,3}[^`]*`{1,3}/g, (m) => m.replace(/`/g, '')).replace(/^\s*[-*]\s+/gm, '').replace(/\n{3,}/g, '\n\n').trim()
}

function EmailGate({ onEmailSubmit, businessName, primaryColor }: { onEmailSubmit: (email: string) => void; businessName: string; primaryColor: string }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')

  function handleSubmit() {
    const trimmed = email.trim()
    if (!trimmed) {
      setError('Please enter your email address')
      return
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(trimmed)) {
      setError('Please enter a valid email address')
      return
    }
    setError('')
    onEmailSubmit(trimmed)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 24px', textAlign: 'center', flex: 1 }}>
      <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: primaryColor, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px' }}>
        <MessageCircle size={24} color="#fff" />
      </div>
      <h3 style={{ fontSize: '16px', fontWeight: 600, margin: '0 0 8px 0', color: '#1a1a1a' }}>Welcome to {businessName}</h3>
      <p style={{ fontSize: '13px', color: '#666', margin: '0 0 20px 0', lineHeight: '1.5' }}>Enter your email to start chatting with our AI assistant</p>
      <input
        type="email"
        placeholder="your@email.com"
        value={email}
        onChange={(e) => { setEmail(e.target.value); setError('') }}
        onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
        style={{
          width: '100%', maxWidth: '260px', fontSize: '13px', padding: '10px 14px',
          borderRadius: '8px', border: error ? '1px solid #ef4444' : '1px solid #ddd',
          outline: 'none', marginBottom: '8px', boxSizing: 'border-box',
        }}
      />
      {error && <p style={{ fontSize: '11px', color: '#ef4444', margin: '0 0 8px 0' }}>{error}</p>}
      <button
        onClick={handleSubmit}
        style={{
          width: '100%', maxWidth: '260px', padding: '10px 0', borderRadius: '8px',
          border: 'none', background: primaryColor, color: '#fff', fontSize: '13px',
          fontWeight: 600, cursor: 'pointer',
        }}
      >Continue</button>
    </div>
  )
}

function BookingForm({ data, onConfirm, onCancel, isSubmitting }: {
  data: { lead_name: string; lead_email: string; lead_phone: string; preferred_time: string; notes?: string }
  onConfirm: () => void; onCancel: () => void; isSubmitting: boolean
}) {
  const date = new Date(data.preferred_time)
  const rows: [string, string][] = [
    ['Name', data.lead_name],
    ['Email', data.lead_email],
    ['Phone', data.lead_phone],
    ['Date', date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })],
    ['Time', date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })],
  ]
  if (data.notes) rows.push(['Notes', data.notes])
  return (
    <div style={{ padding: '12px', maxWidth: '90%', borderRadius: '12px', borderTopLeftRadius: '4px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
        <Calendar size={14} color="#16a34a" />
        <span style={{ fontSize: '12px', fontWeight: 600, color: '#166534' }}>Confirm Your Booking</span>
      </div>
      <div style={{ marginBottom: '12px' }}>
        {rows.map(([label, value]) => (
          <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', fontSize: '11px' }}>
            <span style={{ color: '#666' }}>{label}</span>
            <span style={{ fontWeight: 500, color: '#1a1a1a', textAlign: 'right', maxWidth: '60%', wordBreak: 'break-word' }}>{value}</span>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          onClick={onConfirm}
          disabled={isSubmitting}
          style={{
            flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
            padding: '8px 0', borderRadius: '8px', fontSize: '12px', fontWeight: 600,
            color: '#fff', background: '#16a34a', border: 'none', cursor: isSubmitting ? 'not-allowed' : 'pointer',
            opacity: isSubmitting ? 0.5 : 1,
          }}
        >
          {isSubmitting ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCircle2 size={14} />} Book Viewing
        </button>
        <button
          onClick={onCancel}
          disabled={isSubmitting}
          style={{
            padding: '8px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 500,
            color: '#666', background: '#fff', border: '1px solid #ddd', cursor: isSubmitting ? 'not-allowed' : 'pointer',
            opacity: isSubmitting ? 0.5 : 1,
          }}
        >Cancel</button>
      </div>
    </div>
  )
}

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

export default function ChatWidget({ businessName, businessSlug, primaryColor, secondaryColor, isPulse, cardBg, textColor, font, defaultOpen = false, fullPage = false }: Props) {
  const [open, setOpen] = useState(fullPage || defaultOpen)
  const [visitorEmail, setVisitorEmail] = useState<string | null>(() => getStoredEmail(businessSlug))
  const [showEmailGate, setShowEmailGate] = useState(false)
  const { messages, isLoading, error, sendMessage, bookingData, clearBookingData, clearMessages } = useChat(businessName, businessSlug, visitorEmail || undefined)
  const [input, setInput] = useState('')
  const [bookingSuccess, setBookingSuccess] = useState(false)
  const [bookingSubmitting, setBookingSubmitting] = useState(false)
  const [bookingError, setBookingError] = useState('')
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const p = primaryColor
  const s = secondaryColor

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, bookingData, bookingError, bookingSuccess])

  useEffect(() => { setBookingError('') }, [messages])

  useEffect(() => {
    if (open && !visitorEmail && !fullPage) {
      setShowEmailGate(true)
    }
  }, [open, visitorEmail, fullPage])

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
      const res = await fetch('/api/book-appointment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bookingData) })
      const body = await res.json()
      if (res.ok) {
        setBookingSuccess(true)
        clearBookingData()
        setTimeout(() => setBookingSuccess(false), 3000)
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
      if (!visitorEmail && !fullPage) {
        setShowEmailGate(true)
      }
      setOpen(true)
    } else {
      setOpen(false)
    }
  }

  const showChat = visitorEmail || fullPage

  return (
    <div style={fullPage ? { position: 'fixed', inset: 0, zIndex: 2147483647, fontFamily: font } : { position: 'fixed', bottom: '20px', right: '20px', zIndex: 2147483647, fontFamily: font }}>
      {!fullPage && (
        <button
          onClick={handleOpen}
          style={{
            width: '56px', height: '56px', borderRadius: '50%', border: 'none', cursor: 'pointer',
            background: p, display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 4px 20px rgba(0,0,0,0.25)', transition: 'transform 0.2s',
          }}
          onMouseEnter={(e) => { (e.target as HTMLElement).style.transform = 'scale(1.05)' }}
          onMouseLeave={(e) => { (e.target as HTMLElement).style.transform = 'scale(1)' }}
        >
          {open ? <X size={24} color="#fff" /> : <MessageCircle size={24} color="#fff" />}
        </button>
      )}

      {open && (
        <div style={fullPage ? {
          width: '100%', height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column',
          background: cardBg, border: 'none', borderRadius: 0,
        } : {
          position: 'absolute', bottom: '70px', right: '0', width: '360px', height: '520px',
          borderRadius: '16px', overflow: 'hidden', display: 'flex', flexDirection: 'column',
          boxShadow: '0 12px 40px rgba(0,0,0,0.2)', background: cardBg,
          border: fullPage ? 'none' : `1px solid ${isPulse ? '#333' : '#e5e5e5'}`,
        }}>
          <div style={{ padding: '16px', background: p, display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: 'rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <MessageCircle size={16} color="#fff" />
            </div>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: '13px', fontWeight: 600, color: '#fff', margin: 0 }}>Chat with {businessName}</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#4ade80' }} />
                <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.7)' }}>Online</span>
              </div>
            </div>
            {showChat && messages.length > 0 && (
              <button
                onClick={clearMessages}
                title="New conversation"
                style={{ background: 'rgba(255,255,255,0.15)', border: 'none', cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Plus size={14} color="rgba(255,255,255,0.8)" />
              </button>
            )}
            {!fullPage && (
              <button onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', borderRadius: '8px' }}>
                <X size={16} color="rgba(255,255,255,0.7)" />
              </button>
            )}
          </div>

          {!showChat ? (
            <EmailGate onEmailSubmit={handleEmailSubmit} businessName={businessName} primaryColor={primaryColor} />
          ) : (
            <>
              <div style={{ flex: 1, padding: '16px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', background: fullPage ? '#f8f8f8' : (isPulse ? '#111' : '#f8f8f8') }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: p, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <MessageCircle size={12} color="#fff" />
                  </div>
                  <div style={{ borderRadius: '12px', borderTopLeftRadius: '4px', padding: '8px 12px', maxWidth: '80%', background: cardBg, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
                    <p style={{ fontSize: '12px', lineHeight: '1.5', whiteSpace: 'pre-wrap', color: textColor, margin: 0 }}>Hi! I&apos;m the AI assistant for {businessName}. How can I help you today?</p>
                  </div>
                </div>

                {messages.map((msg: { role: string; parts: string }, i: number) => (
                  <div key={i} style={{ display: 'flex', gap: '8px', flexDirection: msg.role === 'user' ? 'row-reverse' : 'row' }}>
                    {msg.role !== 'user' && (
                      <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: p, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <MessageCircle size={12} color="#fff" />
                      </div>
                    )}
                    <div style={{
                      borderRadius: '12px', padding: '8px 12px', maxWidth: '80%',
                      ...(msg.role === 'user'
                        ? { borderTopRightRadius: '4px', background: p, color: '#fff' }
                        : { borderTopLeftRadius: '4px', background: cardBg, color: textColor }),
                      boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                    }}>
                      <p style={{ fontSize: '12px', lineHeight: '1.5', whiteSpace: 'pre-wrap', margin: 0 }}>{formatMessage(msg.parts)}</p>
                    </div>
                  </div>
                ))}

                {bookingData && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: p, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <MessageCircle size={12} color="#fff" />
                    </div>
                    <BookingForm data={bookingData} onConfirm={handleBookingConfirm} onCancel={() => clearBookingData()} isSubmitting={bookingSubmitting} />
                  </div>
                )}

                {bookingSuccess && (
                  <div style={{ borderRadius: '12px', borderTopLeftRadius: '4px', padding: '10px 14px', maxWidth: '80%', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                    <p style={{ fontSize: '12px', fontWeight: 500, color: '#166534', margin: 0 }}>Appointment booked! A confirmation email has been sent.</p>
                  </div>
                )}

                {bookingError && (
                  <div style={{ borderRadius: '12px', borderTopLeftRadius: '4px', padding: '10px 14px', maxWidth: '80%', background: '#fef2f2', border: '1px solid #fecaca' }}>
                    <p style={{ fontSize: '12px', fontWeight: 500, color: '#991b1b', margin: 0 }}>{bookingError}</p>
                  </div>
                )}

                {isLoading && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: p, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <MessageCircle size={12} color="#fff" />
                    </div>
                    <div style={{ borderRadius: '12px', borderTopLeftRadius: '4px', padding: '10px 12px', background: cardBg, boxShadow: '0 1px 3px rgba(0,0,0,0.06)', display: 'flex', gap: '6px' }}>
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: p, animation: 'bounce 1s infinite 0ms' }} />
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: p, animation: 'bounce 1s infinite 150ms' }} />
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: p, animation: 'bounce 1s infinite 300ms' }} />
                    </div>
                  </div>
                )}

                {error && <div style={{ padding: '8px 12px', borderRadius: '8px', fontSize: '11px', background: '#fef2f2', color: '#dc2626' }}>{error}</div>}
                <div ref={messagesEndRef} />
              </div>

              <div style={{ padding: '12px', borderTop: `1px solid ${fullPage ? '#e5e5e5' : (isPulse ? '#333' : '#e5e5e5')}`, background: cardBg }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    style={{ flex: 1, fontSize: '12px', padding: '8px 12px', borderRadius: '8px', border: `1px solid ${fullPage ? '#ddd' : (isPulse ? '#333' : '#ddd')}`, outline: 'none', color: textColor, background: fullPage ? '#fff' : (isPulse ? '#111' : '#fff') }}
                    placeholder="Type a message..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                    disabled={isLoading}
                  />
                  <button
                    onClick={handleSend}
                    disabled={isLoading || !input.trim()}
                    style={{ width: '36px', height: '36px', borderRadius: '8px', border: 'none', background: p, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: isLoading || !input.trim() ? 0.4 : 1, flexShrink: 0 }}
                  >
                    <Send size={14} color="#fff" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
