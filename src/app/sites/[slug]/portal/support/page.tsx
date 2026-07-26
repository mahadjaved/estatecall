'use client'

import { useEffect, useState, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { useClientAuth } from '@/lib/client-auth'
import { format } from 'date-fns'
import { Loader2, MessageSquare, LogOut, Send, ArrowLeft, Plus } from 'lucide-react'
import PortalShell from '@/components/site/PortalShell'
import { buttonStyle, buttonHoverHandlers } from '@/components/site/primitives'
import type { SiteTheme } from '@/components/site/theme'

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
  const [business, setBusiness] = useState<{ id: string } | null>(null)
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

  if (authLoading || !business) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: '#9A7B4F' }} strokeWidth={1.5} />
      </div>
    )
  }

  const fieldStyle = (theme: SiteTheme) => ({
    width: '100%',
    background: theme.surface,
    border: `1px solid ${theme.hairline}`,
    borderRadius: '2px',
    padding: '11px 14px',
    fontSize: '13px',
    color: theme.text,
    outline: 'none',
  })

  /* signed-out */
  if (!user) {
    return (
      <PortalShell
        slug={slug}
        wide
        headerRight={({ theme }) => (
          <div className="flex items-center gap-3">
            <Link href={`/sites/${slug}/portal/login`} className="site-link text-[11px] font-medium uppercase tracking-[0.18em]" style={{ color: theme.text }}>Sign in</Link>
            <Link href={`/sites/${slug}/portal/signup`} style={{ ...buttonStyle(theme, 'solid'), padding: '10px 20px' }} {...buttonHoverHandlers('solid', theme)}>Get started</Link>
          </div>
        )}
      >
        {({ theme }) => (
          <div className="py-24 text-center">
            <MessageSquare className="mx-auto mb-6 h-9 w-9" strokeWidth={1.25} style={{ color: theme.accent }} />
            <h1 className="text-[32px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Support</h1>
            <p className="mx-auto mt-3 max-w-md text-[14px] leading-[1.8]" style={{ color: theme.muted }}>
              Sign in to open a conversation with our team — we reply within one business day.
            </p>
            <div className="mt-8">
              <Link href={`/sites/${slug}/portal/login`} style={buttonStyle(theme, 'solid')} {...buttonHoverHandlers('solid', theme)}>Sign in</Link>
            </div>
          </div>
        )}
      </PortalShell>
    )
  }

  /* signed-in */
  return (
    <PortalShell
      slug={slug}
      wide
      headerRight={({ theme }) => (
        <div className="flex items-center gap-2 sm:gap-4">
          <nav className="hidden items-center gap-5 md:flex" aria-label="Portal">
            <Link href={`/sites/${slug}/portal`} className="site-link text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.faint }}>My viewings</Link>
            <Link href={`/sites/${slug}/portal/support`} className="text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.text, borderBottom: `1px solid ${theme.accent}`, paddingBottom: '2px' }}>Support</Link>
          </nav>
          <span aria-hidden className="hidden h-4 w-px md:block" style={{ background: theme.hairline }} />
          <button onClick={handleSignOut} aria-label="Sign out" className="flex h-9 w-9 items-center justify-center" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px', color: theme.muted }}>
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}
    >
      {({ theme }) => (
        <div className="py-4">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.28em]" style={{ color: theme.accent }}>Client Portal</p>
              <h1 className="mt-3 text-[34px] font-medium leading-tight" style={{ fontFamily: theme.serifStack, color: theme.text }}>Support</h1>
            </div>
            <button onClick={() => { setShowNewTicket(true); setActiveTicket(null) }} style={{ ...buttonStyle(theme, 'solid'), padding: '12px 22px' }} {...buttonHoverHandlers('solid', theme)}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} /> New message
            </button>
          </div>

          {/* mobile nav */}
          <div className="mb-8 flex gap-6 md:hidden" style={{ borderBottom: `1px solid ${theme.hairline}` }}>
            <Link href={`/sites/${slug}/portal`} className="pb-3 text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.faint }}>My viewings</Link>
            <Link href={`/sites/${slug}/portal/support`} className="pb-3 text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.text, borderBottom: `1px solid ${theme.accent}` }}>Support</Link>
          </div>

          <div className="grid gap-6 md:grid-cols-[280px_1fr]">
            {/* Ticket list */}
            <div>
              <p className="mb-4 text-[10px] font-medium uppercase tracking-[0.26em]" style={{ color: theme.faint }}>Conversations</p>
              {loading ? (
                <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin" style={{ color: theme.accent }} strokeWidth={1.5} /></div>
              ) : tickets.length === 0 && !showNewTicket ? (
                <div className="py-14 text-center" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                  <p className="text-[13px]" style={{ color: theme.muted }}>No conversations yet.</p>
                  <button onClick={() => setShowNewTicket(true)} className="mt-4 text-[11px] font-medium uppercase tracking-[0.18em] underline-offset-4 hover:underline" style={{ color: theme.accent }}>Start one</button>
                </div>
              ) : (
                <div className="space-y-2">
                  {tickets.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => { setActiveTicket(t); setShowNewTicket(false); fetchMessages(t.id) }}
                      className="w-full p-4 text-left transition-colors duration-300"
                      style={{
                        border: `1px solid ${activeTicket?.id === t.id ? theme.accent : theme.hairline}`,
                        background: activeTicket?.id === t.id ? theme.accentSoft : theme.surface,
                        borderRadius: '2px',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13.5px] font-medium" style={{ color: theme.text, fontFamily: theme.serifStack }}>{t.subject}</span>
                        <span className="shrink-0 px-2 py-0.5 text-[9px] uppercase tracking-[0.14em]" style={{ border: `1px solid ${theme.hairline}`, color: theme.faint, borderRadius: '2px' }}>{t.status}</span>
                      </div>
                      <div className="mt-1 text-[11px]" style={{ color: theme.faint }}>{format(new Date(t.created_at), 'MMM d, yyyy')}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Conversation / new ticket */}
            <div style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px', background: theme.surface }}>
              {showNewTicket ? (
                <div className="p-6 sm:p-8">
                  <h2 className="text-[22px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>New conversation</h2>
                  <div className="mt-6 space-y-4">
                    <div>
                      <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>Your name</label>
                      <input value={ticketName} onChange={(e) => setTicketName(e.target.value)} placeholder={user.user_metadata?.full_name || 'Optional'} style={fieldStyle(theme)} />
                    </div>
                    <div>
                      <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>Subject</label>
                      <input value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} placeholder="e.g. Question about 12 Gallery Row" style={fieldStyle(theme)} />
                    </div>
                    <div>
                      <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>Message</label>
                      <textarea value={firstMessage} onChange={(e) => setFirstMessage(e.target.value)} rows={5} placeholder="How may we help?" style={{ ...fieldStyle(theme), resize: 'none' }} />
                    </div>
                    <div className="flex gap-3 pt-2">
                      <button onClick={handleCreateTicket} disabled={creating || !ticketSubject.trim() || !firstMessage.trim()} style={{ ...buttonStyle(theme, 'solid'), padding: '12px 24px', opacity: creating || !ticketSubject.trim() || !firstMessage.trim() ? 0.5 : 1 }} {...buttonHoverHandlers('solid', theme)}>
                        {creating ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <>Send message <Send className="h-3.5 w-3.5" strokeWidth={1.5} /></>}
                      </button>
                      <button onClick={() => setShowNewTicket(false)} style={{ padding: '12px 20px', fontSize: '11px', fontWeight: 500, letterSpacing: '0.16em', textTransform: 'uppercase', border: `1px solid ${theme.hairline}`, color: theme.muted, background: 'transparent', borderRadius: '2px', cursor: 'pointer' }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              ) : activeTicket ? (
                <div className="flex h-[520px] flex-col">
                  <div className="flex items-center justify-between gap-4 px-6 py-4" style={{ borderBottom: `1px solid ${theme.hairline}` }}>
                    <div>
                      <h2 className="text-[18px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>{activeTicket.subject}</h2>
                      <p className="text-[11px]" style={{ color: theme.faint }}>Opened {format(new Date(activeTicket.created_at), 'MMMM d, yyyy')} · {activeTicket.status}</p>
                    </div>
                    <button onClick={() => { setActiveTicket(null); setMessages([]) }} className="hidden sm:flex" aria-label="Close conversation" style={{ color: theme.faint }}>
                      <ArrowLeft className="h-4 w-4 rotate-180" strokeWidth={1.5} />
                    </button>
                  </div>
                  <div className="flex-1 space-y-4 overflow-y-auto p-6" style={{ background: theme.raised }}>
                    {messages.map((m) => (
                      <div key={m.id} className={`flex ${m.sender_type === 'client' ? 'justify-end' : 'justify-start'}`}>
                        <div className="max-w-[80%] px-4 py-3" style={{ background: m.sender_type === 'client' ? (theme.dark ? '#F2EFE9' : '#1C1B19') : theme.surface, color: m.sender_type === 'client' ? (theme.dark ? '#121110' : '#FAFAF8') : theme.text, border: m.sender_type === 'client' ? 'none' : `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                          <p className="text-[13px] leading-[1.7]">{m.message}</p>
                          <p className="mt-1.5 text-[10px]" style={{ color: m.sender_type === 'client' ? (theme.dark ? '#6E6A63' : '#9B958A') : theme.faint }}>
                            {m.sender_type === 'agent' ? (m.sender_name || 'Team') : 'You'} · {format(new Date(m.created_at), 'MMM d, h:mm a')}
                          </p>
                        </div>
                      </div>
                    ))}
                    {messages.length === 0 && <p className="py-10 text-center text-[13px]" style={{ color: theme.faint }}>No messages yet.</p>}
                    <div ref={messagesEndRef} />
                  </div>
                  <div className="flex items-center gap-3 p-4" style={{ borderTop: `1px solid ${theme.hairline}` }}>
                    <input
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                      placeholder="Write a reply…"
                      aria-label="Write a reply"
                      className="flex-1 bg-transparent px-1 py-2.5 text-[13px] outline-none"
                      style={{ borderBottom: `1px solid ${theme.hairline}`, color: theme.text }}
                    />
                    <button
                      onClick={handleSendMessage}
                      disabled={sending || !newMessage.trim()}
                      aria-label="Send"
                      className="flex h-10 w-10 shrink-0 items-center justify-center transition-opacity disabled:opacity-40"
                      style={{ background: theme.dark ? '#F2EFE9' : '#1C1B19', color: theme.dark ? '#121110' : '#FAFAF8', borderRadius: '2px' }}
                    >
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <Send className="h-4 w-4" strokeWidth={1.5} />}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex h-[520px] flex-col items-center justify-center text-center">
                  <MessageSquare className="mb-4 h-8 w-8" strokeWidth={1} style={{ color: theme.faint }} />
                  <p className="text-[17px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Select a conversation</p>
                  <p className="mt-1.5 text-[13px]" style={{ color: theme.muted }}>Or start a new one — we reply within one business day.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  )
}
