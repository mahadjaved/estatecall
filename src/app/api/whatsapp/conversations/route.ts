/**
 * GET /api/whatsapp/conversations
 *
 * Conversation list for the WhatsApp Web inbox: every contact of the signed-in
 * business plus a preview of the latest message and the unread counter.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { closeInactiveChats } from '@/lib/whatsapp/routing'
import type { StoredContact, StoredMessage } from '@/lib/whatsapp/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requirePermission('whatsapp', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  await closeInactiveChats(auth.businessId)

  const params = request.nextUrl.searchParams
  const search = (params.get('search') || '').trim()
  const cursor = params.get('before')?.split('|')
  const pageSize = 200
  if (cursor && (
    cursor.length !== 2 ||
    (cursor[0] !== 'null' && (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(cursor[0]) ||
      !Number.isFinite(Date.parse(cursor[0]))
    )) ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(cursor[1])
  )) {
    return NextResponse.json({ error: 'Invalid conversation page' }, { status: 400 })
  }
  const status = (request.nextUrl.searchParams.get('status') || '').trim()
  const tagIds = [...new Set(params.getAll('tag'))].filter(Boolean)
  const contactIds = [...new Set(params.getAll('contact'))].filter(Boolean)
  const company = (params.get('company') || '').trim()
  const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
  if (tagIds.length > 50 || contactIds.length > 8 || [...tagIds, ...contactIds].some(id => !idPattern.test(id))) {
    return NextResponse.json({ error: 'Invalid conversation filters' }, { status: 400 })
  }
  const preview = '*, preview:messages!messages_contact_id_fkey(content, sender, status, message_type, timestamp)'

  let query = supabase
    .from('contacts')
    .select(tagIds.length ? `${preview}, matching_tags:contact_tags!inner(tag_id)` : preview)
    .eq('business_id', auth.businessId)
    .eq('preview.business_id', auth.businessId)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .order('timestamp', { referencedTable: 'preview', ascending: false })
    .order('id', { referencedTable: 'preview', ascending: false })
    .limit(1, { referencedTable: 'preview' })
    .limit(pageSize + 1)

  if (cursor) {
    const [timestamp, contactId] = cursor
    query = timestamp === 'null'
      ? query.is('last_message_at', null).lt('id', contactId)
      : query.or(`last_message_at.lt."${timestamp}",and(last_message_at.eq."${timestamp}",id.lt.${contactId}),last_message_at.is.null`)
  }

  // Sales Agents can never enumerate another agent's transfers. The service
  // client bypasses RLS, so this explicit predicate is mandatory.
  if (!auth.isOwner) query = query.eq('assigned_to', auth.userId)
  if (contactIds.length) query = query.in('id', contactIds)
  if (company) query = query.eq('company', company)
  if (tagIds.length) query = query.in('matching_tags.tag_id', tagIds)

  const assignment = params.get('assignment')
  if (assignment === 'closed') query = query.eq('status', 'closed')
  if (assignment?.startsWith('agent:')) {
    query = query.neq('status', 'closed').eq('assigned_to', assignment.slice(6))
  }
  if (assignment === 'open' || assignment === 'waiting') {
    query = query.neq('status', 'closed').is('assigned_to', null)
      .eq('bot_status', assignment === 'open' ? 'active' : 'paused')
  }

  if (search) {
    const term = search.replace(/[%_,()"\\]/g, ' ').trim()
    const digits = term.replace(/\D/g, '')
    if (term) {
      const fields = [`name.ilike."%${term}%"`, `email.ilike."%${term}%"`, `wa_username.ilike."%${term}%"`]
      if (digits) fields.push(`phone_number.ilike.%${digits}%`)
      query = query.or(fields.join(','))
    }
  }

  if (status === 'unread') query = query.gt('unread_count', 0)
  if (status === 'unassigned') query = query.eq('status', 'open').is('assigned_to', null)
  if (status === 'waiting') query = query.not('whatsapp_waiting_since', 'is', null)
  if (status === 'expiring') {
    const now = Date.now()
    const hour = 60 * 60 * 1000
    query = query.gt('whatsapp_waiting_since', new Date(now - 24 * hour).toISOString())
      .lte('whatsapp_waiting_since', new Date(now - 22 * hour).toISOString())
  }
  if (status && ['open', 'pending', 'closed'].includes(status)) {
    query = query.eq('status', status)
  }

  const { data: contacts, error } = await query

  if (error) {
    console.error('[whatsapp] failed to load conversations:', error.message)
    return NextResponse.json({ error: 'Failed to load conversations' }, { status: 500 })
  }

  type Preview = Pick<StoredMessage, 'content' | 'sender' | 'status' | 'message_type' | 'timestamp'>
  const rows = (contacts || []).slice(0, pageSize) as unknown as Array<StoredContact & { preview: Preview[]; matching_tags?: { tag_id: string }[] }>
  const last = rows.at(-1)
  const nextCursor = (contacts?.length ?? 0) > pageSize && last
    ? `${last.last_message_at ?? 'null'}|${last.id}`
    : null
  if (rows.length === 0) return NextResponse.json({ conversations: [], businessId: auth.businessId })

  // Tags for every listed conversation, in one round-trip.
  const { data: tagRows } = await supabase
    .from('contact_tags')
    .select('contact_id, tags(id, name, color)')
    .in('contact_id', rows.map((r) => r.id))

  type TagRef = { id: string; name: string; color: string }
  const tagsByContact = new Map<string, TagRef[]>()
  for (const row of (tagRows || []) as unknown as Array<{ contact_id: string; tags: TagRef | TagRef[] | null }>) {
    if (!row.tags) continue
    // PostgREST returns the embedded row as an object or an array depending on
    // how the relationship is inferred — normalise both.
    const refs = Array.isArray(row.tags) ? row.tags : [row.tags]
    const list = tagsByContact.get(row.contact_id) || []
    list.push(...refs)
    tagsByContact.set(row.contact_id, list)
  }

  const assignedIds = [...new Set(rows.map((row) => row.assigned_to).filter(Boolean))] as string[]
  const assigneeNames = new Map<string, string>()
  const { data: presence } = assignedIds.length ? await supabase.from('whatsapp_inbox_presence')
    .select('user_id, last_seen_at').eq('business_id', auth.businessId).in('user_id', assignedIds)
    : { data: [] }
  const now = Date.now()
  const availability = new Map((presence || []).map((row) => [row.user_id, now - Date.parse(row.last_seen_at) < 90_000]))
  await Promise.all(assignedIds.map(async (userId) => {
    const { data } = await supabase.auth.admin.getUserById(userId)
    const user = data?.user
    const meta = (user?.user_metadata || {}) as Record<string, unknown>
    assigneeNames.set(
      userId,
      (typeof meta.full_name === 'string' && meta.full_name) ||
        (typeof meta.name === 'string' && meta.name) ||
        user?.email ||
        'Sales Agent'
    )
  }))

  const conversations = rows
    .map(({ preview, matching_tags: _matchingTags, ...contact }) => {
      const assigneeName = contact.assigned_to ? assigneeNames.get(contact.assigned_to) || 'Sales Agent' : null
      const systemTag = contact.status === 'closed'
        ? { key: 'closed', label: 'Closed', color: '#64748b' }
        : contact.assigned_to
          ? { key: `agent:${contact.assigned_to}`, label: assigneeName, color: '#7c3aed' }
          : contact.bot_status === 'active'
            ? { key: 'open', label: 'Open', color: '#16a34a' }
            : { key: 'waiting', label: 'Waiting', color: '#d97706' }
      return {
        ...contact,
        phone_number: contact.phone_number || '',
        last_message: preview[0] || null,
        tags: tagsByContact.get(contact.id) || [],
        assignee: contact.assigned_to ? {
          user_id: contact.assigned_to, full_name: assigneeName,
          available: availability.get(contact.assigned_to) ?? null,
        } : null,
        system_tag: systemTag,
      }
    })
  return NextResponse.json({ conversations, businessId: auth.businessId, nextCursor })
}
