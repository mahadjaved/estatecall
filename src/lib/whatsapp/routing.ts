import { resolveListingReference } from '@/lib/ai/agent-resolver'
import { normalizePermissions } from '@/lib/permissions'
import { createServiceClient } from './supabase'

export type AssignmentSource = 'manual' | 'ai_round_robin' | 'ai_fixed' | 'ai_rule'

export interface EligibleSalesAgent {
  userId: string
  joinedAt: string
}

export interface ChatAssignmentResult {
  assignedTo: string | null
  source: AssignmentSource | null
  listingId: string | null
  reason: string | null
}

export async function getEligibleSalesAgents(businessId: string): Promise<EligibleSalesAgent[]> {
  const supabase = createServiceClient()
  if (!supabase) return []

  const { data } = await supabase
    .from('business_members')
    .select('user_id, role, permissions, is_active, joined_at')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .order('joined_at', { ascending: true })

  return (data || [])
    .filter((member: any) => member.role !== 'owner' && normalizePermissions(member.permissions).whatsapp === 'full')
    .map((member: any) => ({ userId: member.user_id, joinedAt: member.joined_at }))
}

export async function assignChat(input: {
  businessId: string
  contactId: string
  assignedTo: string
  source: AssignmentSource
  assignedBy?: string | null
  listingId?: string | null
  summary?: string | null
}): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase) return false

  const eligible = await getEligibleSalesAgents(input.businessId)
  if (!eligible.some((agent) => agent.userId === input.assignedTo)) return false

  const now = new Date().toISOString()
  const { data: contactBefore } = await supabase
    .from('contacts')
    .select('lead_id, phone_number, assigned_to, status')
    .eq('id', input.contactId)
    .eq('business_id', input.businessId)
    .maybeSingle()
  if (
    (contactBefore as { assigned_to?: string | null; status?: string } | null)?.assigned_to === input.assignedTo &&
    (contactBefore as { status?: string } | null)?.status !== 'closed'
  ) return true

  const { data: updatedContact, error } = await supabase
    .from('contacts')
    .update({
      assigned_to: input.assignedTo,
      assigned_at: now,
      assignment_source: input.source,
      assignment_listing_id: input.listingId || null,
      ai_handoff_summary: input.summary || null,
      status: 'pending',
      bot_status: 'paused',
      ai_autoreply_disabled: true,
    })
    .eq('id', input.contactId)
    .eq('business_id', input.businessId)
    .select('id')
    .maybeSingle()

  if (error || !updatedContact) {
    console.error('[chat routing] contact assignment failed:', error?.message || 'contact not found')
    return false
  }

  // Mirror the transfer to the linked CRM client so operational isolation is
  // consistent between WhatsApp and Clients.
  if ((contactBefore as { lead_id?: string | null } | null)?.lead_id) {
    await supabase.from('leads').update({ assigned_to: input.assignedTo }).eq('id', (contactBefore as any).lead_id)
  } else if ((contactBefore as { phone_number?: string } | null)?.phone_number) {
    await supabase
      .from('leads')
      .update({ assigned_to: input.assignedTo })
      .eq('business_id', input.businessId)
      .eq('phone', (contactBefore as any).phone_number)
  }

  // Close any prior open assignment before writing the new history row.
  await supabase
    .from('chat_assignments')
    .update({ closed_at: now })
    .eq('contact_id', input.contactId)
    .is('closed_at', null)

  const { error: historyError } = await supabase.from('chat_assignments').insert({
    business_id: input.businessId,
    contact_id: input.contactId,
    assigned_to: input.assignedTo,
    assigned_by: input.assignedBy || null,
    source: input.source,
    listing_id: input.listingId || null,
    assigned_at: now,
  })

  if (historyError) console.error('[chat routing] history insert failed:', historyError.message)

  // Private assignment notification: the owner can see every row through
  // RLS, while only the selected Sales Agent can see this recipient row.
  await supabase.from('notifications').insert({
    business_id: input.businessId,
    recipient_user_id: input.assignedTo,
    type: 'whatsapp',
    title: 'New WhatsApp chat assigned',
    description: input.source === 'manual' ? 'The workspace owner transferred a chat to you.' : 'AI transferred a chat to you.',
    ref_id: input.contactId,
    is_read: false,
  })
  return true
}

/** Listing rule first; global fixed/round-robin mode handles all other chats. */
export async function routeAutomaticTransfer(input: {
  businessId: string
  contactId: string
  incomingText: string
  listingId?: string | null
  summary?: string | null
}): Promise<ChatAssignmentResult> {
  const supabase = createServiceClient()
  if (!supabase) return { assignedTo: null, source: null, listingId: null, reason: 'Database not configured' }

  const eligible = await getEligibleSalesAgents(input.businessId)
  if (eligible.length === 0) {
    await supabase.from('contacts').update({ status: 'pending', bot_status: 'paused', ai_autoreply_disabled: true }).eq('id', input.contactId)
    return { assignedTo: null, source: null, listingId: null, reason: 'No active Sales Agent has WhatsApp Full Access' }
  }

  const listing = input.listingId
    ? { id: input.listingId }
    : await resolveListingReference(input.businessId, input.incomingText)
  const listingId = listing?.id || null

  if (listingId) {
    const { data: rule } = await supabase
      .from('chat_routing_rules')
      .select('sales_agent_id')
      .eq('business_id', input.businessId)
      .eq('listing_id', listingId)
      .maybeSingle()
    const ruleAgent = (rule as { sales_agent_id?: string } | null)?.sales_agent_id
    if (ruleAgent && eligible.some((agent) => agent.userId === ruleAgent)) {
      const ok = await assignChat({
        businessId: input.businessId,
        contactId: input.contactId,
        assignedTo: ruleAgent,
        source: 'ai_rule',
        listingId,
        summary: input.summary,
      })
      if (ok) return { assignedTo: ruleAgent, source: 'ai_rule', listingId, reason: null }
    }
  }

  const { data: rawSettings } = await supabase
    .from('chat_transfer_settings')
    .select('mode, fixed_agent_id, round_robin_cursor')
    .eq('business_id', input.businessId)
    .maybeSingle()
  const settings = (rawSettings || { mode: 'round_robin', fixed_agent_id: null, round_robin_cursor: 0 }) as {
    mode: 'round_robin' | 'fixed'
    fixed_agent_id: string | null
    round_robin_cursor: number
  }

  let assignedTo: string | null = null
  let source: AssignmentSource

  if (settings.mode === 'fixed') {
    source = 'ai_fixed'
    assignedTo = eligible.some((agent) => agent.userId === settings.fixed_agent_id)
      ? settings.fixed_agent_id
      : null
    if (!assignedTo) {
      await supabase.from('contacts').update({ status: 'pending', bot_status: 'paused', ai_autoreply_disabled: true }).eq('id', input.contactId)
      return { assignedTo: null, source: null, listingId, reason: 'The fixed Sales Agent is unavailable or lacks WhatsApp Full Access' }
    }
  } else {
    source = 'ai_round_robin'
    const { data: claimed, error: claimError } = await supabase.rpc('next_round_robin_sales_agent', {
      target_business_id: input.businessId,
      eligible_agent_ids: eligible.map((agent) => agent.userId),
    })
    if (claimError) {
      console.error('[chat routing] round-robin claim failed:', claimError.message)
      return { assignedTo: null, source: null, listingId, reason: 'Round-robin assignment failed' }
    }
    assignedTo = typeof claimed === 'string' ? claimed : null
    if (!assignedTo) return { assignedTo: null, source: null, listingId, reason: 'No eligible Sales Agent' }
  }

  const ok = await assignChat({
    businessId: input.businessId,
    contactId: input.contactId,
    assignedTo,
    source,
    listingId,
    summary: input.summary,
  })
  return ok
    ? { assignedTo, source, listingId, reason: null }
    : { assignedTo: null, source: null, listingId, reason: 'Assignment failed' }
}

export async function closeInactiveChats(businessId: string): Promise<number> {
  const supabase = createServiceClient()
  if (!supabase) return 0

  const result = await supabase.rpc('whatsapp_close_inactive_chats', { workspace_id: businessId })
  if (!result.error && typeof result.data === 'number') return result.data

  const { data: settings } = await supabase
    .from('chat_transfer_settings')
    .select('inactivity_minutes')
    .eq('business_id', businessId)
    .maybeSingle()
  const minutes = Math.min(Math.max(Number((settings as any)?.inactivity_minutes) || 1440, 5), 10080)
  const cutoff = new Date(Date.now() - minutes * 60_000).toISOString()
  const now = new Date().toISOString()

  const { data: closed, error } = await supabase
    .from('contacts')
    .update({ status: 'closed', closed_at: now, bot_status: 'paused' })
    .eq('business_id', businessId)
    .neq('status', 'closed')
    .lt('last_message_at', cutoff)
    .select('id')

  if (error) {
    console.error('[chat routing] inactivity close failed:', error.message)
    return 0
  }

  const ids = (closed || []).map((row: any) => row.id)
  if (ids.length > 0) {
    await supabase.from('chat_assignments').update({ closed_at: now }).in('contact_id', ids).is('closed_at', null)
  }
  return ids.length
}
