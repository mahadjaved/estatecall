'use client'

import { useEffect, useState, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { useClientAuth } from '@/lib/client-auth'
import { format } from 'date-fns'
import {
  Calendar, Clock, Loader2, CheckCircle2, MessageSquare,
  LogOut, Send, ArrowLeft, ArrowRight
} from 'lucide-react'
import type { Business, Website } from '@/types'

interface Ticket {
  id: string
  business_id: string
  client_email: string
  client_name: string | null
  subject: string
  status: string
  created_at: string
}

interface TicketMessage {
  id: string
  ticket_id: string
  sender_type: 'client' | 'agent'
  sender_name: string | null
  message: string
  created_at: string
}

export default function SupportPage() {
  const params = useParams()
  const router = useRouter()
  const slug = params.slug as string
  const { user, loading: authLoading, signOut } = useClientAuth()
  const [business, setBusiness] = useState<Business | null>(null)
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [loading, setLoading] = useState(true)
  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null)
  const [messages, setMessages] = useState<TicketMessage[]>([])
  const [newMessage, setNewMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [ticketName, setTicketName] = useState('')
  const [ticketSubject, setTicketSubject] = useState('')
  const [firstMessage, setFirstMessage] = useState('')
  const [creating, setCreating] = useState(false)
  const [showNewTicket, setShowNewTicket] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    async function fetchBiz() {
      const supabase = createClient()
      const { data: biz } = await supabase.from('businesses').select('*').eq('slug', slug).single()
      if (biz) setBusiness(biz)
    }
    fetchBiz()
  }, [slug])

  useEffect(() => {
    if (!user || !business) return
    async function fetchTickets() {
      setLoading(true)
      const res = await fetch(`/api/tickets?business_id=${business!.id}&email=${encodeURIComponent(user!.email!)}`)
      const data = await res.json()
      setTickets(data.tickets || [])
      setLoading(false)
    }
    fetchTickets()
  }, [user, business])

  async function fetchMessages(ticketId: string) {
    const supabase = createClient()
    const { data } = await supabase
      .from('ticket_messages')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true })
    setMessages((data ?? []) as TicketMessage[])
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100)
  }

  async function handleCreateTicket() {
    if (!business || !firstMessage.trim() || !ticketSubject.trim() || !user) return
    setCreating(true)
    const supabase = createClient()

    const { data: ticket, error: ticketErr } = await supabase
      .from('tickets')
      .insert({
        business_id: business.id,
        client_email: user.email,
        client_name: ticketName || user.user_metadata?.full_name || user.email?.split('@')[0],
        subject: ticketSubject,
      })
      .select()
      .single()

    if (ticket && !ticketErr) {
      await supabase.from('ticket_messages').insert({
        ticket_id: ticket.id,
        sender_type: 'client',
        sender_name: ticketName || user.user_metadata?.full_name || user.email?.split('@')[0],
        message: firstMessage,
      })
      await supabase.from('notifications').insert({
        business_id: business.id,
        type: 'ticket',
        title: 'New Support Ticket',
        description: `${ticketName || user.email} opened: ${ticketSubject}`,
      })
      setTickets((prev) => [ticket, ...prev])
      setActiveTicket(ticket)
      setShowNewTicket(false)
      setTicketName('')
      setTicketSubject('')
      setFirstMessage('')
      fetchMessages(ticket.id)
    }
    setCreating(false)
  }

  async function handleSendMessage() {
    if (!activeTicket || !newMessage.trim()) return
    setSending(true)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('ticket_messages')
      .insert({
        ticket_id: activeTicket.id,
        sender_type: 'client',
        sender_name: user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Client',
        message: newMessage,
      })
      .select()
      .single()
    if (data && !error) {
      setMessages((prev) => [...prev, data as TicketMessage])
      setNewMessage('')
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100)
    }
    setSending(false)
  }

  async function handleSignOut() {
    await signOut()
    router.push(`/sites/${slug}/portal/login`)
  }

  const p = '#1a3a2a'

  if (authLoading || !business) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#f5f3ef' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: p }} />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="min-h-screen" style={{ background: '#f5f3ef', fontFamily: 'Inter' }}>
        <header className="border-b" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
          <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Link href={`/sites/${slug}`} className="text-[12px] font-medium hover:opacity-70 transition-opacity" style={{ color: '#888' }}>
                ← Back to {business.name}
              </Link>
            </div>
            <div className="flex items-center gap-3">
              <Link href={`/sites/${slug}/portal/login`} className="px-4 py-2 rounded-xl text-[13px] font-semibold" style={{ color: '#1a3a2a' }}>Sign In</Link>
              <Link href={`/sites/${slug}/portal/signup`} className="px-5 py-2 rounded-xl text-[13px] font-semibold text-white" style={{ background: '#1a3a2a' }}>Get Started</Link>
            </div>
          </div>
        </header>
        <main className="max-w-3xl mx-auto py-20 px-6 text-center">
          <div className="w-20 h-20 rounded-2xl mx-auto mb-6 flex items-center justify-center" style={{ background: '#e8f5e9' }}>
            <MessageSquare className="w-9 h-9" style={{ color: '#1a3a2a' }} />
          </div>
          <h1 className="text-[28px] font-bold mb-3" style={{ color: '#1a1a1a' }}>Get Support</h1>
          <p className="text-[15px] mb-8 max-w-md mx-auto" style={{ color: '#888' }}>Sign in to chat with our support team.</p>
          <Link href={`/sites/${slug}/portal/login`} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-[14px] font-semibold text-white" style={{ background: '#1a3a2a' }}>
            Sign In <ArrowRight className="w-4 h-4" />
          </Link>
        </main>
      </div>
    )
  }

  if (activeTicket) {
    return (
      <div className="min-h-screen flex flex-col" style={{ background: '#f5f3ef', fontFamily: 'Inter' }}>
        <header className="border-b shrink-0" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
          <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button onClick={() => { setActiveTicket(null); setMessages([]) }} className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-gray-100 transition-colors">
                <ArrowLeft className="w-4 h-4" style={{ color: '#555' }} />
              </button>
              <div>
                <span className="text-[15px] font-bold" style={{ color: '#1a1a1a' }}>{activeTicket.subject}</span>
                <span className="text-[11px] ml-2 px-2 py-0.5 rounded-full font-bold" style={{
                  background: activeTicket.status === 'open' ? '#dcfce7' : activeTicket.status === 'resolved' ? '#e0e7ff' : '#f3f4f6',
                  color: activeTicket.status === 'open' ? '#166534' : activeTicket.status === 'resolved' ? '#3730a3' : '#6b7280'
                }}>
                  {activeTicket.status}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link href={`/sites/${slug}/portal`} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-medium hover:bg-black/5 transition-colors" style={{ color: '#555' }}>
                <Calendar className="w-3.5 h-3.5" /> Viewings
              </Link>
              <button onClick={handleSignOut} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-medium border hover:bg-black/5 transition-colors" style={{ borderColor: '#ddd', color: '#555' }}>
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="max-w-2xl mx-auto space-y-4">
            {messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.sender_type === 'client' ? 'justify-end' : 'justify-start'}`}>
                <div className="max-w-[75%] rounded-2xl px-4 py-3" style={{
                  background: msg.sender_type === 'client' ? '#1a3a2a' : '#fff',
                  color: msg.sender_type === 'client' ? '#fff' : '#1a1a1a',
                  border: msg.sender_type === 'client' ? 'none' : '1px solid #eee',
                }}>
                  <div className="text-[11px] font-bold mb-1" style={{ opacity: 0.6 }}>
                    {msg.sender_type === 'client' ? 'You' : msg.sender_name || 'Agent'}
                  </div>
                  <p className="text-[14px] leading-relaxed whitespace-pre-wrap">{msg.message}</p>
                  <div className="text-[10px] mt-1.5" style={{ opacity: 0.4 }}>
                    {format(new Date(msg.created_at), 'h:mm a')}
                  </div>
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
        </div>

        <div className="border-t px-4 py-3 shrink-0" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
          <div className="max-w-2xl mx-auto flex items-center gap-2">
            <input
              type="text"
              placeholder="Type your message..."
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendMessage()}
              className="flex-1 px-4 py-2.5 rounded-xl border text-[14px] outline-none"
              style={{ borderColor: '#ddd', background: '#fafafa', color: '#1a1a1a' }}
            />
            <button
              onClick={handleSendMessage}
              disabled={!newMessage.trim() || sending}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white disabled:opacity-50"
              style={{ background: '#1a3a2a' }}
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen" style={{ background: '#f5f3ef', fontFamily: 'Inter' }}>
      <header className="border-b" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Link href={`/sites/${slug}`} className="text-[12px] font-medium hover:opacity-70 transition-opacity" style={{ color: '#888' }}>
              ← Back to {business.name}
            </Link>
          </div>
          <nav className="hidden md:flex items-center gap-1">
            <Link href={`/sites/${slug}/portal`} className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[13px] font-medium hover:bg-black/5 transition-colors" style={{ color: '#555' }}>
              <Calendar className="w-3.5 h-3.5" /> My Viewings
            </Link>
            <Link href={`/sites/${slug}/portal/support`} className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[13px] font-semibold" style={{ background: '#1a3a2a', color: '#fff' }}>
              <MessageSquare className="w-3.5 h-3.5" /> Support
            </Link>
          </nav>
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: '#f0f0f0' }}>
              <div className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold text-white" style={{ background: '#1a3a2a' }}>
                {(user.user_metadata?.full_name || user.email || 'U').charAt(0).toUpperCase()}
              </div>
              <span className="text-[12px] font-medium" style={{ color: '#555' }}>{user.user_metadata?.full_name || user.email?.split('@')[0]}</span>
            </div>
            <button onClick={handleSignOut} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-medium border hover:bg-black/5 transition-colors" style={{ borderColor: '#ddd', color: '#555' }}>
              <LogOut className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto py-10 px-6">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-[26px] font-bold" style={{ color: '#1a1a1a' }}>Support</h1>
            <p className="text-[13px] mt-1" style={{ color: '#888' }}>{user.email}</p>
          </div>
          <button
            onClick={() => setShowNewTicket(true)}
            className="px-5 py-2.5 rounded-xl text-[13px] font-semibold text-white"
            style={{ background: '#1a3a2a' }}
          >
            + New Ticket
          </button>
        </div>

        {showNewTicket && (
          <div className="rounded-2xl p-6 mb-6" style={{ background: '#fff', border: '1px solid #eee' }}>
            <h3 className="text-[16px] font-bold mb-4" style={{ color: '#1a1a1a' }}>Start a Conversation</h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Your name (optional)"
                value={ticketName}
                onChange={(e) => setTicketName(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border text-[14px] outline-none"
                style={{ borderColor: '#ddd', background: '#fafafa', color: '#1a1a1a' }}
              />
              <input
                type="text"
                placeholder="Subject"
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border text-[14px] outline-none"
                style={{ borderColor: '#ddd', background: '#fafafa', color: '#1a1a1a' }}
              />
              <textarea
                placeholder="How can we help you?"
                value={firstMessage}
                onChange={(e) => setFirstMessage(e.target.value)}
                rows={3}
                className="w-full px-4 py-3 rounded-xl border text-[14px] outline-none resize-none"
                style={{ borderColor: '#ddd', background: '#fafafa', color: '#1a1a1a' }}
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCreateTicket}
                  disabled={!ticketSubject.trim() || !firstMessage.trim() || creating}
                  className="px-5 py-2.5 rounded-xl text-[13px] font-semibold text-white disabled:opacity-50"
                  style={{ background: '#1a3a2a' }}
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin inline" /> : 'Send'}
                </button>
                <button
                  onClick={() => { setShowNewTicket(false); setTicketName(''); setTicketSubject(''); setFirstMessage('') }}
                  className="px-4 py-2.5 rounded-xl text-[13px] font-medium border"
                  style={{ borderColor: '#ddd', color: '#666' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: p }} />
          </div>
        ) : tickets.length === 0 && !showNewTicket ? (
          <div className="text-center py-24 rounded-2xl" style={{ background: '#fff', border: '1px solid #eee' }}>
            <div className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: '#f5f5f5' }}>
              <MessageSquare className="w-7 h-7" style={{ color: '#ccc' }} />
            </div>
            <p className="text-[16px] font-bold mb-1.5" style={{ color: '#1a1a1a' }}>No support tickets</p>
            <p className="text-[13px] mb-5" style={{ color: '#888' }}>Start a conversation with our team</p>
            <button
              onClick={() => setShowNewTicket(true)}
              className="px-5 py-2.5 rounded-xl text-[13px] font-semibold text-white"
              style={{ background: '#1a3a2a' }}
            >
              New Ticket
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {tickets.map((ticket) => (
              <button
                key={ticket.id}
                onClick={() => { setActiveTicket(ticket); fetchMessages(ticket.id) }}
                className="w-full text-left rounded-2xl p-5 hover:shadow-md transition-all"
                style={{ background: '#fff', border: '1px solid #eee' }}
              >
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[15px] font-bold" style={{ color: '#1a1a1a' }}>{ticket.subject}</h3>
                  <span className="text-[11px] px-2.5 py-1 rounded-full font-bold" style={{
                    background: ticket.status === 'open' ? '#dcfce7' : ticket.status === 'resolved' ? '#e0e7ff' : '#f3f4f6',
                    color: ticket.status === 'open' ? '#166534' : ticket.status === 'resolved' ? '#3730a3' : '#6b7280'
                  }}>
                    {ticket.status}
                  </span>
                </div>
                <div className="text-[12px]" style={{ color: '#888' }}>
                  {format(new Date(ticket.created_at), 'MMM d, yyyy h:mm a')}
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
