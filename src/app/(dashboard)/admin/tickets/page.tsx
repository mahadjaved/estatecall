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
import { cn } from '@/lib/utils'
import { SelectMenu } from '@/components/ui/select-menu'
import { getAccessibleBusiness } from '@/lib/business/access'
import { ORB_CLEARANCE, useKeepOrbAbove, useOrbClearance } from '@/hooks/use-assistant-corner'
import { useModuleAccess } from '@/hooks/use-business-access'
import { useDockMode } from '@/hooks/use-dock-mode'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ScrollArea } from '@/components/ui/scroll-area'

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

/** Badge variants rather than fixed hex pairs, so statuses follow the theme
 *  (including monochrome) instead of staying green/orange/indigo. */
const statusVariant: Record<string, 'default' | 'secondary' | 'outline'> = {
  open: 'default',
  in_progress: 'secondary',
  resolved: 'outline',
  closed: 'outline',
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
      return <Circle className="size-3.5 fill-[hsl(var(--success))] text-[hsl(var(--success))]" />
    case 'in_progress':
      return <Clock className="size-3.5 text-[hsl(var(--warning))]" />
    case 'resolved':
      return <CheckCircle2 className="size-3.5 text-[hsl(var(--info))]" />
    case 'closed':
      return <CheckCircle2 className="size-3.5 text-muted-foreground" />
    default:
      return <Circle className="size-3.5 text-muted-foreground" />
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
  const dock = useDockMode()
  const messagesEndRef = useRef<HTMLDivElement>(null)
  // The in-app assistant's orb floats in the bottom-right corner, where the
  // reply box ends in Send. These let it rest just above the reply box and
  // keep the newest message clear of it. The ticket list gets the same room
  // on screens narrow enough for it to end under the orb, and none otherwise.
  const listRef = useOrbClearance()
  const threadRef = useOrbClearance('end')
  const replyRowRef = useKeepOrbAbove()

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

  return (
    <div
      className={cn(
        'flex flex-col gap-6 animate-in fade-in duration-500',
        dock ? 'h-[calc(100vh-12rem)] min-h-[420px]' : 'h-[calc(100vh-8rem)]'
      )}
    >
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Tickets</h1>
        <p className="text-muted-foreground">Manage support conversations.</p>
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        {/* ---- Ticket list ---- */}
        <div className="flex w-[340px] shrink-0 flex-col overflow-hidden rounded-xl border bg-card">
          <div className="space-y-3 border-b p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tickets…"
                className="pl-9"
                aria-label="Search tickets"
              />
            </div>

            {/* A five-item TabsList needs ~315px of label and padding, but this
                column is 340px wide — the triggers overflowed their rounded
                container. A select holds the same five options in fixed width,
                and matches how Clients and Appointments filter by status. */}
            <SelectMenu
              className="w-full"
              aria-label="Filter by status"
              value={filter}
              onChange={(v) => setFilter(v as FilterTab)}
              options={filterTabs.map((tab) => ({
                value: tab,
                label: tab === 'all' ? 'All statuses' : statusLabels[tab] ?? tab,
              }))}
            />
          </div>

          <ScrollArea ref={listRef} className="min-h-0 flex-1">
            {loading ? (
              <div className="space-y-3 p-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex gap-3">
                    <Skeleton className="size-9 shrink-0 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                <MessageSquare className="size-8 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No tickets found.</p>
              </div>
            ) : (
              <div className="divide-y">
                {filteredTickets.map((ticket) => {
                  const active = ticket.id === activeTicketId
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setActiveTicketId(ticket.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex w-full gap-3 p-3 text-left transition-colors',
                        active ? 'bg-muted' : 'hover:bg-muted/50'
                      )}
                    >
                      <Avatar className="size-9 shrink-0">
                        <AvatarFallback className="text-xs">
                          {ticket.client_name.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">
                            {ticket.client_name}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {format(new Date(ticket.created_at), 'MMM d')}
                          </span>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {ticket.client_email}
                        </p>
                        <p className="mt-1 truncate text-sm">{ticket.subject}</p>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <StatusIcon status={ticket.status} />
                          <Badge
                            variant={statusVariant[ticket.status] ?? 'secondary'}
                            className="text-[10px]"
                          >
                            {statusLabels[ticket.status] ?? ticket.status}
                          </Badge>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
            {!loading && filteredTickets.length > 0 && <div style={{ height: ORB_CLEARANCE }} />}
          </ScrollArea>
        </div>

        {/* ---- Conversation ---- */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
          {!activeTicket ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
              <MessageSquare className="size-12 text-muted-foreground/40" />
              <p className="text-sm font-medium">Select a ticket to view the conversation</p>
              <p className="text-sm text-muted-foreground">Choose one from the list on the left.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{activeTicket.subject}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted-foreground">
                    <User className="size-3.5 shrink-0" />
                    {activeTicket.client_name} · {activeTicket.client_email}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <OperationalAssignmentSelect
                    type="ticket"
                    permission="tickets"
                    recordId={activeTicket.id}
                    value={activeTicket.assigned_to}
                    onAssigned={(assigned_to) =>
                      setTickets((prev) =>
                        prev.map((t) =>
                          t.id === activeTicket.id ? { ...t, assigned_to } : t
                        )
                      )
                    }
                  />
                  <SelectMenu
                    size="sm"
                    className="w-[150px]"
                    disabled={!canEdit}
                    aria-label="Ticket status"
                    value={activeTicket.status}
                    onChange={(v) => handleStatusChange(activeTicket.id, v)}
                    options={[
                      { value: 'open', label: 'Open' },
                      { value: 'in_progress', label: 'In Progress' },
                      { value: 'resolved', label: 'Resolved' },
                      { value: 'closed', label: 'Closed' },
                    ]}
                  />
                  {updatingStatus && (
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  )}
                </div>
              </div>

              {/* Message thread */}
              <ScrollArea ref={threadRef} className="min-h-0 flex-1">
                <div className="space-y-4 p-5">
                  {messagesLoading ? (
                    <div className="space-y-4">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <div
                          key={i}
                          className={cn('flex', i % 2 === 0 ? 'justify-start' : 'justify-end')}
                        >
                          <Skeleton className="h-14 w-[60%] rounded-lg" />
                        </div>
                      ))}
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-16">
                      <MessageSquare className="size-8 text-muted-foreground/50" />
                      <p className="text-sm text-muted-foreground">No messages yet.</p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isAgent = msg.sender_type === 'agent'
                      return (
                        <div
                          key={msg.id}
                          className={cn('flex', isAgent ? 'justify-end' : 'justify-start')}
                        >
                          <div
                            className={cn(
                              'flex max-w-[75%] flex-col',
                              isAgent ? 'items-end' : 'items-start'
                            )}
                          >
                            <span className="mb-1 text-xs text-muted-foreground">
                              {msg.sender_name}
                            </span>
                            <div
                              className={cn(
                                'whitespace-pre-wrap break-words rounded-lg px-3.5 py-2.5 text-sm leading-relaxed',
                                isAgent
                                  ? 'rounded-br-sm bg-primary text-primary-foreground'
                                  : 'rounded-bl-sm border bg-muted'
                              )}
                            >
                              {msg.message}
                            </div>
                            <span className="mt-1 text-xs text-muted-foreground">
                              {format(new Date(msg.created_at), 'MMM d, h:mm a')}
                            </span>
                          </div>
                        </div>
                      )
                    })
                  )}
                  {/* Room for the assistant's orb under the newest message; no
                      height when the orb is off. */}
                  <div
                    ref={messagesEndRef}
                    style={messages.length > 0 ? { height: ORB_CLEARANCE } : undefined}
                  />
                </div>
              </ScrollArea>

              {/* Composer */}
              <div ref={replyRowRef} className="flex items-center gap-2 border-t p-3">
                <Input
                  value={replyText}
                  disabled={!canEdit}
                  placeholder={canEdit ? 'Type your reply…' : 'You have read-only access'}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      handleSendReply()
                    }
                  }}
                  aria-label="Reply message"
                />
                <Button
                  size="icon"
                  onClick={handleSendReply}
                  disabled={!canEdit || replyText.trim() === '' || sending}
                  aria-label="Send reply"
                  className="shrink-0"
                >
                  {sending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
