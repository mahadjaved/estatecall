'use client'

import { bookingFeedback, bookingRequestId } from '@/lib/crm/booking/client'

import { useState, useEffect, useRef } from 'react'
import { useChat } from '@/hooks/useChat'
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

function BookingForm({ data, onConfirm, onCancel, isSubmitting }: {
  data: { lead_name: string; lead_email: string; lead_phone: string; preferred_time: string; notes?: string }
  onConfirm: () => void
  onCancel: () => void
  isSubmitting: boolean
}) {
  const date = new Date(data.preferred_time)
  const formattedDate = date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  const formattedTime = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })

  return (
    <div className="rounded-xl p-3 max-w-[90%]" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
      <div className="flex items-center gap-2 mb-2">
        <Calendar className="w-4 h-4" style={{ color: '#16a34a' }} />
        <span className="text-[12px] font-semibold" style={{ color: '#166534' }}>Confirm Your Booking</span>
      </div>
      <div className="space-y-1.5 mb-3">
        <div className="flex justify-between text-[11px]">
          <span style={{ color: '#666' }}>Name</span>
          <span className="font-medium" style={{ color: '#1a1a1a' }}>{data.lead_name}</span>
        </div>
        <div className="flex justify-between text-[11px]">
          <span style={{ color: '#666' }}>Email</span>
          <span className="font-medium" style={{ color: '#1a1a1a' }}>{data.lead_email}</span>
        </div>
        <div className="flex justify-between text-[11px]">
          <span style={{ color: '#666' }}>Phone</span>
          <span className="font-medium" style={{ color: '#1a1a1a' }}>{data.lead_phone}</span>
        </div>
        <div className="flex justify-between text-[11px]">
          <span style={{ color: '#666' }}>Date</span>
          <span className="font-medium" style={{ color: '#1a1a1a' }}>{formattedDate}</span>
        </div>
        <div className="flex justify-between text-[11px]">
          <span style={{ color: '#666' }}>Time</span>
          <span className="font-medium" style={{ color: '#1a1a1a' }}>{formattedTime}</span>
        </div>
        {data.notes && (
          <div className="flex justify-between text-[11px]">
            <span style={{ color: '#666' }}>Notes</span>
            <span className="font-medium text-right max-w-[60%]" style={{ color: '#1a1a1a' }}>{data.notes}</span>
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <button
          onClick={onConfirm}
          disabled={isSubmitting}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[12px] font-semibold text-white transition-all disabled:opacity-50"
          style={{ background: '#16a34a' }}
        >
          {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          Book Viewing
        </button>
        <button
          onClick={onCancel}
          disabled={isSubmitting}
          className="px-3 py-2 rounded-lg text-[12px] font-medium border transition-all disabled:opacity-50"
          style={{ borderColor: '#ddd', color: '#666' }}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

export default function HomeWidget() {
  const { messages, isLoading, error, sendMessage, bookingData, clearBookingData } = useChat()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [bookingSuccess, setBookingSuccess] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const bookingKeys = useRef(new Map<string, string>())
  const bookingPending = useRef(false)
  const [bookingError, setBookingError] = useState('')
  const [bookingSubmitting, setBookingSubmitting] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, bookingData])

  function handleSend() {
    if (!input.trim() || isLoading) return
    sendMessage(input.trim())
    setInput('')
  }

  async function handleBookingConfirm() {
    if (!bookingData || bookingPending.current) return
    bookingPending.current = true
    setBookingSubmitting(true)
    setBookingError('')
    try {
      const res = await fetch('/api/book-appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...bookingData, requestId: bookingRequestId(bookingKeys.current, bookingData) }),
      })
      const body = await res.json()
      if (res.ok) {
        setConfirmation(bookingFeedback(body.confirmation))
        setBookingSuccess(true)
        clearBookingData()
        setTimeout(() => setBookingSuccess(false), 3000)
      } else setBookingError(body.error || 'Booking failed. Please try again.')
    } catch {
      setBookingError('Network error. Please try again.')
    }
    bookingPending.current = false
    setBookingSubmitting(false)
  }

  function handleBookingCancel() {
    clearBookingData()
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

            {bookingData && (
              <div className="flex gap-2">
                <div className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center" style={{ background: '#1a3a2a' }}>
                  <MessageCircle className="w-3 h-3 text-white" />
                </div>
                <BookingForm
                  data={bookingData}
                  onConfirm={handleBookingConfirm}
                  onCancel={handleBookingCancel}
                  isSubmitting={bookingSubmitting}
                />
              </div>
            )}

            {bookingError && <p role="alert" className="text-sm text-destructive">{bookingError}</p>}
            {bookingSuccess && (
              <div className="flex gap-2">
                <div className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center" style={{ background: '#1a3a2a' }}>
                  <MessageCircle className="w-3 h-3 text-white" />
                </div>
                <div className="rounded-xl rounded-tl-sm px-3 py-2 max-w-[80%]" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                  <p className="text-[12px] font-medium" style={{ color: '#166534' }}>
                    Your viewing is booked. {confirmation}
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
            <p className="text-center text-[10px] mt-2" style={{ color: '#aaa' }}>Powered by AI Assistant</p>
          </div>
        </div>
      )}
    </>
  )
}
