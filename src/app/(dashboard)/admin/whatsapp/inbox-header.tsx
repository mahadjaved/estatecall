'use client'

import type { Ref } from 'react'
import { ArrowLeft, Check, MoreVertical } from 'lucide-react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Conversation } from './types'
import { Avatar, contactAddress, WA } from './ui'

type Status = Conversation['status']
const labels: Record<Status, string> = { open: 'Open', pending: 'In progress', closed: 'Closed' }

export function InboxHeader({ conversation, theme, canEdit, agents, transferring, detailsOpen, detailsRef,
  onDetails, onBack, onStatus, onTransfer, onBot, onClear, onRefresh }: {
  conversation: Conversation
  theme: typeof WA.light | typeof WA.dark
  canEdit: boolean
  agents?: { user_id: string; full_name: string }[]
  transferring: boolean
  detailsOpen: boolean
  detailsRef: Ref<HTMLButtonElement>
  onDetails: () => void
  onBack: () => void
  onStatus: (status: Status) => void
  onTransfer: (userId: string) => void
  onBot: () => void
  onClear: () => void
  onRefresh: () => void
}) {
  const nextStatus: Status = conversation.assigned_to ? 'pending' : 'open'
  const address = contactAddress(conversation)
  return (
    <header className="flex h-[59px] shrink-0 items-center gap-2 px-2 sm:gap-3 sm:px-4"
      style={{ background: theme.headerBg, color: theme.text, borderLeft: `1px solid ${theme.border}` }}>
      <button type="button" aria-label="Back to conversations" onClick={onBack} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-black/5 sm:hidden">
        <ArrowLeft className="size-5" />
      </button>
      <button ref={detailsRef} type="button" onClick={onDetails} aria-expanded={detailsOpen}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:outline focus-visible:outline-2">
        <Avatar name={conversation.name} phone={address} size={36} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{conversation.name || address}</span>
          <span className="block truncate text-xs" style={{ color: theme.textSecondary }}>
            {conversation.name ? address : 'WhatsApp contact'}
          </span>
        </span>
      </button>
      <span className="shrink-0 whitespace-nowrap rounded-full bg-black/5 px-2 py-1 text-xs dark:bg-white/10">
        {labels[conversation.status]}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="Conversation actions" className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10">
            <MoreVertical className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem onSelect={onDetails}>{detailsOpen ? 'Hide contact details' : 'Contact details'}</DropdownMenuItem>
          <DropdownMenuItem onSelect={onRefresh}>Refresh conversation</DropdownMenuItem>
          {canEdit && <>
            <DropdownMenuSeparator />
            {conversation.status !== nextStatus && <DropdownMenuItem onSelect={() => onStatus(nextStatus)}>
              {conversation.status === 'closed' ? 'Reopen conversation' : `Set as ${labels[nextStatus].toLowerCase()}`}
            </DropdownMenuItem>}
            {conversation.status !== 'closed' && <DropdownMenuItem onSelect={() => onStatus('closed')}>Close conversation</DropdownMenuItem>}
            {agents && <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={transferring}>Transfer chat</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {conversation.assignee && <DropdownMenuLabel>Assigned to {conversation.assignee.full_name}</DropdownMenuLabel>}
                {!agents.length && <DropdownMenuItem disabled>No eligible agents</DropdownMenuItem>}
                {agents.map(agent => <DropdownMenuItem key={agent.user_id}
                  disabled={conversation.assigned_to === agent.user_id} onSelect={() => onTransfer(agent.user_id)}>
                  {agent.full_name}{conversation.assigned_to === agent.user_id && <Check className="ml-2 size-4" />}
                </DropdownMenuItem>)}
              </DropdownMenuSubContent>
            </DropdownMenuSub>}
            <DropdownMenuItem onSelect={onBot}>{conversation.bot_status === 'active' ? 'Pause automation' : 'Resume automation'}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={onClear}>Clear chat…</DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
