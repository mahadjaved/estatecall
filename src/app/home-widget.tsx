'use client'

import { useState, useEffect, useRef } from 'react'
import { useChat, getBrowserTimezone, type BookingFormPayload } from '@/hooks/useChat'
import { Send, X, MessageCircle, Calendar, Loader2, CheckCircle2 } from 'lucide-react'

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

function BookingForm({ initialEmail, listingTitle, isSubmitting, serverError, onSubmit, onClose }: {
  initialEmail?: string | null
  listingTitle?: string | null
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

  const labelClass = 'block text-[10px] font-medium uppercase tracking-wide mb-1'
  const inputClass = 'w-full text-[12px] px-2.5 py-2 rounded-lg border focus:outline-none focus:ring-2 transition-all disabled:opacity-50'
  const inputStyle = { borderColor: '#ddd' } as React.CSSProperties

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
    <div className="rounded-xl p-3 max-w-[90%]" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
      <div className="flex items-center gap-2 mb-2">
        <Calendar className="w-4 h-4" style={{ color: '#16a34a' }} />
        <span className="text-[12px] font-semibold flex-1" style={{ color: '#166534' }}>Book Your Viewing</span>
        <button onClick={onClose} disabled={isSubmitting} aria-label="Close booking form" className="text-[#666] hover:text-[#1a1a1a]">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="space-y-2">
        <div>
          <label className={labelClass} style={{ color: '#555' }}>Full name</label>
          <input className={inputClass} style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="John Smith" disabled={isSubmitting} aria-label="Full name" />
        </div>
        <div>
          <label className={labelClass} style={{ color: '#555' }}>Email</label>
          <input className={inputClass} style={inputStyle} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="john@email.com" disabled={isSubmitting} aria-label="Email" />
        </div>
        <div>
          <label className={labelClass} style={{ color: '#555' }}>Phone</label>
          <input className={inputClass} style={inputStyle} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 123 4567" disabled={isSubmitting} aria-label="Phone" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelClass} style={{ color: '#555' }}>Date</label>
            <input className={inputClass} style={inputStyle} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} disabled={isSubmitting} aria-label="Date" />
          </div>
          <div>
            <label className={labelClass} style={{ color: '#555' }}>Time (on the hour)</label>
            <input className={inputClass} style={inputStyle} type="time" step="3600" value={time} onChange={(e) => setTime(e.target.value)} disabled={isSubmitting} aria-label="Time" />
          </div>
        </div>
        <div>
          <label className={labelClass} style={{ color: '#555' }}>Notes (optional)</label>
          <textarea className={`${inputClass} min-h-[52px] resize-y`} style={inputStyle} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Which property, questions…" disabled={isSubmitting} aria-label="Notes" />
        </div>
      </div>
      {(localError || serverError) && (
        <p className="mt-2 text-[11px]" style={{ color: '#b91c1c' }}>{localError || serverError}</p>
      )}
      <button
        onClick={submit}
        disabled={isSubmitting}
        className="w-full mt-3 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[12px] font-semibold text-white transition-all disabled:opacity-50"
        style={{ background: '#16a34a' }}
      >
        {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
        {isSubmitting ? 'Booking…' : 'Book Viewing'}
      </button>
    </div>
  )
}

export default function HomeWidget() {
  const { messages, isLoading, error, sendMessage, bookingForm, clearBookingForm } = useChat()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [bookingSuccess, setBookingSuccess] = useState(false)
  const [bookingSubmitting, setBookingSubmitting] = useState(false)
  const [bookingError, setBookingError] = useState('')
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, bookingForm, bookingSuccess, bookingError])

  function handleSend() {
    if (!input.trim() || isLoading) return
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
        body: JSON.stringify(payload),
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

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className="fixed bottom-6 right-6 w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-all hover:scale-105 z-50"
        style={{ background: '#1a3a2a' }}
      >
        {open ? (
          <X className="w-5 h-5 text-white" />
        ) : (
          <MessageCircle className="w-5 h-5 text-white" />
        )}
      </button>

      {open && (
        <div className="fixed bottom-24 right-6 w-[370px] h-[520px] rounded-2xl overflow-hidden shadow-2xl flex flex-col z-50 animate-slide-up" style={{ border: '1px solid #e5e5e5' }}>
          <div className="p-4 flex items-center gap-3" style={{ background: '#1a3a2a' }}>
            <div className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
              <MessageCircle className="w-4 h-4 text-white" />
            </div>
            <div className="flex-1">
              <p className="text-[13px] font-semibold text-white">AI Assistant</p>
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                <span className="text-[11px] text-white/70">Online</span>
              </div>
            </div>
            <button onClick={() => setOpen(false)} className="p-1 rounded-lg hover:bg-white/10 transition-colors">
              <X className="w-4 h-4 text-white/70" />
            </button>
          </div>

          <div className="flex-1 p-4 overflow-auto space-y-3" style={{ background: '#f8f8f8' }}>
            <div className="flex gap-2">
              <div className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center" style={{ background: '#1a3a2a' }}>
                <MessageCircle className="w-3 h-3 text-white" />
              </div>
              <div className="rounded-xl rounded-tl-sm px-3 py-2 max-w-[80%]" style={{ background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
                <p className="text-[12px] leading-relaxed whitespace-pre-line" style={{ color: '#333' }}>
                  Hello! Thank you for visiting. I&apos;m your AI real estate assistant. I can help you schedule viewings, answer property questions, and more. How can I help?
                </p>
              </div>
            </div>

            {messages.map((msg, i) => (
              <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                {msg.role !== 'user' && (
                  <div className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center" style={{ background: '#1a3a2a' }}>
                    <MessageCircle className="w-3 h-3 text-white" />
                  </div>
                )}
                <div
                  className={`rounded-xl px-3 py-2 max-w-[80%] ${
                    msg.role === 'user' ? 'rounded-tr-sm' : 'rounded-tl-sm'
                  }`}
                  style={{
                    background: msg.role === 'user' ? '#1a3a2a' : '#fff',
                    color: msg.role === 'user' ? '#fff' : '#333',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                  }}
                >
                  <p className="text-[12px] leading-relaxed whitespace-pre-line">{formatMessage(msg.parts)}</p>
                </div>
              </div>
            ))}

            {bookingSuccess && (
              <div className="flex gap-2">
                <div className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center" style={{ background: '#1a3a2a' }}>
                  <MessageCircle className="w-3 h-3 text-white" />
                </div>
                <div className="rounded-xl rounded-tl-sm px-3 py-2 max-w-[80%]" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                  <p className="text-[12px] font-medium" style={{ color: '#166534' }}>
                    Your viewing has been booked! A confirmation email has been sent.
                  </p>
                </div>
              </div>
            )}

            {isLoading && (
              <div className="flex gap-2">
                <div className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center" style={{ background: '#1a3a2a' }}>
                  <MessageCircle className="w-3 h-3 text-white" />
                </div>
                <div className="rounded-xl rounded-tl-sm px-3 py-2.5" style={{ background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
                  <div className="flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: '#1a3a2a', animationDelay: '0ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: '#1a3a2a', animationDelay: '150ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: '#1a3a2a', animationDelay: '300ms' }} />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="p-2 rounded-lg text-[11px] bg-red-50 text-red-600">{error}</div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <div className="p-3 border-t" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
            {bookingForm ? (
              <BookingForm
                initialEmail={null}
                listingTitle={bookingForm.listingTitle}
                isSubmitting={bookingSubmitting}
                serverError={bookingError}
                onSubmit={handleBookingSubmit}
                onClose={() => clearBookingForm()}
              />
            ) : (
              <div className="flex items-center gap-2">
                <input
                  className="flex-1 text-[12px] px-3 py-2 rounded-lg border focus:outline-none focus:ring-2 transition-all"
                  style={{ borderColor: '#ddd' }}
                  placeholder="Type your message..."
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  disabled={isLoading}
                />
                <button
                  onClick={handleSend}
                  disabled={isLoading || !input.trim()}
                  className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 transition-all disabled:opacity-40"
                  style={{ background: '#1a3a2a' }}
                >
                  <Send className="w-3.5 h-3.5 text-white" />
                </button>
              </div>
            )}
            <p className="text-center text-[10px] mt-2" style={{ color: '#aaa' }}>Powered by AI Assistant</p>
          </div>
        </div>
      )}
    </>
  )
}
