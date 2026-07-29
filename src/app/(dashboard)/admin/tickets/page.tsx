'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  MessageSquare,
  Loader2,
  Send,
  Search,
  User,
  CheckCircle2,
  Clock,
  Circle,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { SelectMenu } from '@/components/ui/select-menu'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'

interface Ticket {
  id: string
  business_id: string
  client_name: string
  client_email: string
  subject: string
  status: string
  assigned_to?: string | null
  created_at: string
}

interface TicketMessage {
  id: string
  ticket_id: string
  sender_type: string
  sender_name: string
  message: string
  created_at: string
}

const statusBadge: Record<string, { bg: string; color: string }> = {
  open: { bg: '#dcfce7', color: '#166534' },
  in_progress: { bg: '#ffedd5', color: '#9a3412' },
  resolved: { bg: '#e0e7ff', color: '#3730a3' },
  closed: { bg: '#f3f4f6', color: '#6b7280' },
}

const statusLabels: Record<string, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
}

const filterTabs = ['all', 'open', 'in_progress', 'resolved', 'closed'] as const
type FilterTab = (typeof filterTabs)[number]

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'open':
      return <Circle className="w-3.5 h-3.5" fill="#22c55e" stroke="#22c55e" />
    case 'in_progress':
      return <Clock className="w-3.5 h-3.5" style={{ color: '#f97316' }} />
    case 'resolved':
      return <CheckCircle2 className="w-3.5 h-3.5" style={{ color: '#4f46e5' }} />
    case 'closed':
      return <CheckCircle2 className="w-3.5 h-3.5" style={{ color: '#9ca3af' }} />
    default:
      return <Circle className="w-3.5 h-3.5" style={{ color: 'var(--text-4)' }} />
  }
}

export default function TicketsPage() {
  const { canEdit } = useModuleAccess('tickets')
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<FilterTab>('all')
  const [search, setSearch] = useState('')
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null)
  const [messages, setMessages] = useState<TicketMessage[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const fetchTickets = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      return
    }

    const business = await getAccessibleBusiness(supabase, user, 'id')

    if (!business) {
      setLoading(false)
      return
    }

    const { data } = await supabase
      .from('tickets')
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })

    setTickets(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    fetchTickets()
  }, [fetchTickets])

  // Deep-link from notifications: /admin/tickets?id=<ticketId>
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const id = params.get('id')
    if (id) {
      setActiveTicketId(id)
      params.delete('id')
      const next = params.toString()
      const url = next ? `${window.location.pathname}?${next}` : window.location.pathname
      window.history.replaceState({}, '', url)
    }
  }, [])

  const fetchMessages = useCallback(async (ticketId: string) => {
    setMessagesLoading(true)
    try {
      const supabase = createClient()
      const { data } = await supabase
        .from('ticket_messages')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true })
      setMessages((data ?? []) as TicketMessage[])
    } catch {
      setMessages([])
    }
    setMessagesLoading(false)
  }, [])

  useEffect(() => {
    if (activeTicketId) {
      fetchMessages(activeTicketId)
    } else {
      setMessages([])
    }
  }, [activeTicketId, fetchMessages])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const filteredTickets = tickets.filter((t) => {
    const matchesFilter = filter === 'all' || t.status === filter
    const matchesSearch =
      search === '' ||
      t.client_name.toLowerCase().includes(search.toLowerCase()) ||
      t.client_email.toLowerCase().includes(search.toLowerCase()) ||
      t.subject.toLowerCase().includes(search.toLowerCase())
    return matchesFilter && matchesSearch
  })

  const activeTicket = tickets.find((t) => t.id === activeTicketId) ?? null

  const handleSendReply = async () => {
    if (!canEdit) return
    if (!activeTicketId || replyText.trim() === '' || sending) return
    setSending(true)
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('ticket_messages')
        .insert({
          ticket_id: activeTicketId,
          sender_type: 'agent',
          sender_name: 'Support Agent',
          message: replyText.trim(),
        })
        .select()
        .single()
      if (data && !error) {
        setMessages((prev) => [...prev, data as TicketMessage])
        setReplyText('')
      }
    } catch {
      // ignore
    }
    setSending(false)
  }

  const handleStatusChange = async (ticketId: string, newStatus: string) => {
    if (!canEdit) return
    setUpdatingStatus(true)
    try {
      const supabase = createClient()
      await supabase
        .from('tickets')
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq('id', ticketId)

      const ticket = tickets.find((t) => t.id === ticketId)
      const { data: { user } } = await supabase.auth.getUser()
      if (user && ticket) {
        const business = await getAccessibleBusiness(supabase, user, 'id')
        if (business) {
          await supabase.from('notifications').insert({
            business_id: business.id,
            type: 'ticket',
            title: `Ticket ${newStatus.charAt(0).toUpperCase() + newStatus.slice(1)}`,
            description: `Ticket "${ticket.subject}" marked as ${newStatus}`,
          })
        }
      }

      setTickets((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, status: newStatus } : t))
      )
    } catch {
      // ignore
    }
    setUpdatingStatus(false)
  }

  const activeTicketIdx = filteredTickets.findIndex((t) => t.id === activeTicketId)

  return (
    <div
      className="animate-fade-in"
      style={{ height: 'calc(100vh - 8rem)', display: 'flex', flexDirection: 'column' }}
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>
            Tickets
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Manage support conversations
          </p>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', gap: '16px', minHeight: 0 }}>
        {/* Left Panel - Ticket List */}
        <div
          style={{
            width: '380px',
            minWidth: '320px',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--bg-surface)',
            border: '1px solid hsl(var(--divider))',
            borderRadius: '12px',
            overflow: 'hidden',
          }}
        >
          {/* Search */}
          <div style={{ padding: '12px 16px', borderBottom: '1px solid hsl(var(--divider))' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px',
                borderRadius: '8px',
                background: 'var(--bg-raised)',
                border: '1px solid hsl(var(--divider))',
              }}
            >
              <Search className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
              <input
                type="text"
                placeholder="Search tickets..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  flex: 1,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: '13px',
                  color: 'var(--text-1)',
                }}
              />
            </div>
          </div>

          {/* Filter Tabs */}
          <div
            style={{
              display: 'flex',
              gap: '4px',
              padding: '8px 16px',
              borderBottom: '1px solid hsl(var(--divider))',
              overflowX: 'auto',
            }}
          >
            {filterTabs.map((tab) => (
              <button
                key={tab}
                onClick={() => setFilter(tab)}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 500,
                  border: 'none',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  background: filter === tab ? 'var(--teal-600)' : 'transparent',
                  color: filter === tab ? '#fff' : 'var(--text-3)',
                  transition: 'all 0.15s',
                }}
              >
                {tab === 'all'
                  ? 'All'
                  : tab === 'in_progress'
                  ? 'Active'
                  : tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>

          {/* Ticket List */}
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {loading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '40px 0' }}>
                <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--teal-500)' }} />
              </div>
            ) : filteredTickets.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 16px' }}>
                <MessageSquare
                  className="w-10 h-10 mx-auto mb-3"
                  style={{ color: 'var(--text-3)' }}
                />
                <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>
                  No tickets found
                </p>
                <p className="text-[12px] mt-1" style={{ color: 'var(--text-3)' }}>
                  {search ? 'Try a different search' : 'No tickets yet'}
                </p>
              </div>
            ) : (
              filteredTickets.map((ticket) => {
                const isSelected = ticket.id === activeTicketId
                const badge = statusBadge[ticket.status] ?? statusBadge.open
                return (
                  <div
                    key={ticket.id}
                    onClick={() => setActiveTicketId(ticket.id)}
                    style={{
                      padding: '12px 16px',
                      cursor: 'pointer',
                      borderBottom: '1px solid hsl(var(--divider))',
                      background: isSelected ? 'var(--bg-raised)' : 'transparent',
                      borderLeft: isSelected ? '3px solid var(--teal-600)' : '3px solid transparent',
                      transition: 'background 0.15s',
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected) e.currentTarget.style.background = 'var(--bg-raised)'
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) e.currentTarget.style.background = 'transparent'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                      <div
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '50%',
                          background: 'var(--bg-raised)',
                          border: '1px solid hsl(var(--divider))',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--text-2)',
                          flexShrink: 0,
                        }}
                      >
                        {ticket.client_name.charAt(0).toUpperCase()}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                          }}
                        >
                          <span
                            className="text-[13px] font-medium"
                            style={{
                              color: 'var(--text-1)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {ticket.client_name}
                          </span>
                          <span
                            style={{
                              fontSize: '10px',
                              color: 'var(--text-3)',
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {format(new Date(ticket.created_at), 'MMM d')}
                          </span>
                        </div>
                        <div
                          className="text-[11px]"
                          style={{
                            color: 'var(--text-3)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {ticket.client_email}
                        </div>
                        <div
                          className="text-[12px]"
                          style={{
                            color: 'var(--text-2)',
                            marginTop: '4px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {ticket.subject}
                        </div>
                        <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <StatusIcon status={ticket.status} />
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              padding: '2px 6px',
                              borderRadius: '4px',
                              background: badge.bg,
                              color: badge.color,
                            }}
                          >
                            {statusLabels[ticket.status] ?? ticket.status}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Right Panel - Conversation */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--bg-surface)',
            border: '1px solid hsl(var(--divider))',
            borderRadius: '12px',
            overflow: 'hidden',
            minWidth: 0,
          }}
        >
          {!activeTicket ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <MessageSquare className="w-12 h-12" style={{ color: 'var(--text-3)' }} />
              <p className="text-[14px] font-medium" style={{ color: 'var(--text-3)' }}>
                Select a ticket to view conversation
              </p>
              <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                Choose from the list on the left
              </p>
            </div>
          ) : (
            <>
              {/* Ticket Header */}
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid hsl(var(--divider))',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    className="text-[15px] font-semibold"
                    style={{
                      color: 'var(--text-1)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {activeTicket.subject}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      marginTop: '4px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      className="text-[12px]"
                      style={{ color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <User className="w-3 h-3" />
                      {activeTicket.client_email}
                    </span>
                    <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                      {format(new Date(activeTicket.created_at), 'MMM d, yyyy h:mm a')}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  <OperationalAssignmentSelect
                    type="ticket"
                    permission="tickets"
                    recordId={activeTicket.id}
                    value={activeTicket.assigned_to}
                    onAssigned={(assigned_to) => setTickets((current) => current.map((ticket) => ticket.id === activeTicket.id ? { ...ticket, assigned_to } : ticket))}
                  />
                  <StatusIcon status={activeTicket.status} />
                  <SelectMenu
                    size="sm"
                    align="right"
                    aria-label="Ticket status"
                    disabled={updatingStatus || !canEdit}
                    value={activeTicket.status}
                    onChange={(v) => handleStatusChange(activeTicket.id, v)}
                    options={[
                      { value: 'open', label: 'Open' },
                      { value: 'in_progress', label: 'In Progress' },
                      { value: 'resolved', label: 'Resolved' },
                      { value: 'closed', label: 'Closed' },
                    ]}
                  />
                  {updatingStatus && <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--text-3)' }} />}
                </div>
              </div>

              {/* Message Thread */}
              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                  minHeight: 0,
                }}
              >
                {messagesLoading ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: '40px 0' }}>
                <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--teal-500)' }} />
                  </div>
                ) : messages.length === 0 ? (
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <MessageSquare className="w-8 h-8" style={{ color: 'var(--text-3)' }} />
                    <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>
                      No messages yet
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isAgent = msg.sender_type === 'agent'
                    return (
                      <div
                        key={msg.id}
                        style={{
                          display: 'flex',
                          justifyContent: isAgent ? 'flex-end' : 'flex-start',
                        }}
                      >
                        <div
                          style={{
                            maxWidth: '70%',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: isAgent ? 'flex-end' : 'flex-start',
                          }}
                        >
                          <div
                            className="text-[11px] font-medium"
                            style={{
                              color: 'var(--text-3)',
                              marginBottom: '4px',
                            }}
                          >
                            {msg.sender_name}
                          </div>
                          <div
                            style={{
                              padding: '10px 14px',
                              borderRadius: isAgent ? '12px 12px 4px 12px' : '12px 12px 12px 4px',
                              background: isAgent ? 'var(--teal-600)' : 'var(--bg-raised)',
                              border: isAgent ? 'none' : '1px solid hsl(var(--divider))',
                              color: isAgent ? '#fff' : 'var(--text-1)',
                              fontSize: '13px',
                              lineHeight: '1.5',
                              wordBreak: 'break-word',
                            }}
                          >
                            {msg.message}
                          </div>
                          <div
                            className="text-[10px]"
                            style={{
                              color: 'var(--text-3)',
                              marginTop: '4px',
                            }}
                          >
                            {format(new Date(msg.created_at), 'MMM d, h:mm a')}
                          </div>
                        </div>
                      </div>
                    )
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input Bar */}
              <div
                style={{
                  padding: '12px 20px',
                  borderTop: '1px solid hsl(var(--divider))',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <input
                  type="text"
                  placeholder="Type your reply..."
                  value={replyText}
                  disabled={!canEdit}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      handleSendReply()
                    }
                  }}
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: '1px solid hsl(var(--divider))',
                    background: 'var(--bg-raised)',
                    fontSize: '13px',
                    color: 'var(--text-1)',
                    outline: 'none',
                  }}
                />
                <button
                  onClick={handleSendReply}
                  disabled={!canEdit || replyText.trim() === '' || sending}
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '8px',
                    border: 'none',
                    background:
                      replyText.trim() === '' || sending
                        ? 'var(--bg-raised)'
                        : 'var(--teal-600)',
                    color:
                      replyText.trim() === '' || sending
                        ? 'var(--text-3)'
                        : '#fff',
                    cursor:
                      replyText.trim() === '' || sending ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    transition: 'all 0.15s',
                  }}
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
