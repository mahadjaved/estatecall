/**
 * POST /api/whatsapp/send
 *
 * Sends an outbound message from the dashboard inbox (human agent reply).
 * Accepts either an existing `contactId` or a raw `to` phone number, in which
 * case the contact is created on the fly.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { ensureConfigRow, getWebhookUrl } from '@/lib/whatsapp/config'
import { normalizePhone } from '@/lib/whatsapp/graph'
import { sendAndRecordText, sendAndRecordTemplate, sendAndRecordMedia } from '@/lib/whatsapp/outbound'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { ensureLead, markConversationRead, upsertContactDetailed } from '@/lib/whatsapp/store'
import { dispatchNewContactToFlows } from '@/lib/flows/engine'
import type { StoredContact } from '@/lib/whatsapp/types'
import type { OutboundMediaType } from '@/lib/whatsapp/graph'
import { z } from 'zod'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface SendBody {
  contactId?: string
  to?: string
  content?: string
  templateName?: string
  templateLanguage?: string
  templateParameters?: string[]
  /** Attachment fields — `mediaUrl` must be publicly reachable by Meta. */
  mediaType?: OutboundMediaType
  mediaUrl?: string
  filename?: string
  replyToMessageId?: string
}

const MEDIA_TYPES: OutboundMediaType[] = ['image', 'video', 'document', 'audio']
const sendSchema = z.object({
  contactId: z.string().uuid().optional(), to: z.string().optional(), content: z.string().optional(),
  templateName: z.string().optional(), templateLanguage: z.string().optional(),
  templateParameters: z.array(z.string()).optional(),
  mediaType: z.enum(['image', 'video', 'document', 'audio']).optional(),
  mediaUrl: z.string().optional(), filename: z.string().optional(),
  replyToMessageId: z.string().min(1).max(512).optional(),
})

export async function POST(request: NextRequest) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  let body: SendBody
  try {
    const parsed = sendSchema.safeParse(await request.json())
    if (!parsed.success) return NextResponse.json({ error: 'Invalid message fields', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    body = parsed.data
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const content = (body.content || '').trim()
  const isMedia = Boolean(body.mediaUrl)

  if (isMedia) {
    if (!body.mediaType || !MEDIA_TYPES.includes(body.mediaType)) {
      return NextResponse.json(
        { error: "mediaType must be one of 'image', 'video', 'document', or 'audio'" },
        { status: 400 }
      )
    }
    if (!/^https?:\/\//i.test(body.mediaUrl || '')) {
      return NextResponse.json({ error: 'mediaUrl must be an absolute http(s) URL' }, { status: 400 })
    }
  } else if (!content && !body.templateName) {
    return NextResponse.json({ error: 'Message content is required' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Resolve the contact, scoped to the caller's business.
  let contact: StoredContact | null = null

  if (body.contactId) {
    const { data } = await supabase
      .from('contacts')
      .select('*')
      .eq('id', body.contactId)
      .eq('business_id', auth.businessId)
      .limit(1)
      .maybeSingle()
    contact = (data as StoredContact) || null
    if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
    }
  } else if (body.to) {
    if (!auth.isOwner) {
      return NextResponse.json({ error: 'Sales Agents can only reply to chats transferred to them.' }, { status: 403 })
    }
    const phone = normalizePhone(body.to)
    if (phone.length < 8) return NextResponse.json({ error: 'Invalid phone number' }, { status: 400 })
    const upserted = await upsertContactDetailed({ businessId: auth.businessId, phoneNumber: phone })
    contact = upserted.contact
    if (contact) {
      await ensureLead(auth.businessId, phone)
      // An agent starting a thread with a new number creates a contact
      // just as an inbound message does, so `new_contact` flows fire on
      // this path too. Fire-and-forget — it must not delay the send.
      if (upserted.created) {
        void dispatchNewContactToFlows({ businessId: auth.businessId, contactId: contact.id })
      }
    }
  }

  if (!contact) return NextResponse.json({ error: 'contactId or to is required' }, { status: 400 })

  if (body.replyToMessageId) {
    if (typeof body.replyToMessageId !== 'string' || body.templateName) {
      return NextResponse.json({ error: 'Only text and media messages support a quoted reply.' }, { status: 400 })
    }
    const { data: target, error } = await supabase.from('messages').select('*')
      .eq('business_id', auth.businessId).eq('contact_id', contact.id)
      .eq('wa_message_id', body.replyToMessageId).maybeSingle()
    if (error || !target || ['pending', 'failed'].includes(target.status)) {
      return NextResponse.json({ error: 'The quoted message is unavailable in this conversation.' }, { status: 400 })
    }
    if (!('reply_to_wa_message_id' in target)) return NextResponse.json({ error: 'Apply the WhatsApp message features migration first.' }, { status: 503 })
  }

  // A human reply to an inactivity-closed assigned query resumes that same
  // transfer so the first-response metric is recorded by the message trigger.
  if (contact.status === 'closed') {
    await supabase.from('contacts').update({ status: 'pending', closed_at: null }).eq('id', contact.id)
    if (contact.assigned_to) {
      const { data: latest } = await supabase
        .from('chat_assignments')
        .select('id')
        .eq('contact_id', contact.id)
        .eq('assigned_to', contact.assigned_to)
        .order('assigned_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (latest?.id) await supabase.from('chat_assignments').update({ closed_at: null }).eq('id', latest.id)
    }
  }

  // A human message owns the next turn; keep AI from racing the agent on the
  // customer's reply. Assigned chats already have these values, so this is
  // also safe/idempotent for normal Sales Agent responses.
  await supabase.from('contacts').update({
    status: 'pending',
    bot_status: 'paused',
    ai_autoreply_disabled: true,
  }).eq('id', contact.id).eq('business_id', auth.businessId)

  const config = await ensureConfigRow(auth.businessId, getWebhookUrl(request.nextUrl.origin))
  if (!config) return NextResponse.json({ error: 'WhatsApp is not configured' }, { status: 503 })

  const result = isMedia
    ? await sendAndRecordMedia(config, {
        contactId: contact.id,
        to: contact.phone_number,
        mediaType: body.mediaType!,
        replyToMessageId: body.replyToMessageId,
        mediaUrl: body.mediaUrl!,
        caption: content || undefined,
        filename: body.filename,
        sender: 'agent',
        senderUserId: auth.userId,
      })
    : body.templateName
    ? await sendAndRecordTemplate(config, {
        contactId: contact.id,
        to: contact.phone_number,
        templateName: body.templateName,
        languageCode: body.templateLanguage,
        bodyParameters: body.templateParameters,
        transcriptText: content || undefined,
        senderUserId: auth.userId,
      })
    : await sendAndRecordText(config, {
        contactId: contact.id,
        to: contact.phone_number,
        content,
        replyToMessageId: body.replyToMessageId,
        sender: 'agent',
        senderUserId: auth.userId,
      })

  await markConversationRead(contact.id)

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error || 'Failed to send message',
        errorCode: result.errorCode,
        messages: result.messages,
        contact,
      },
      { status: 502 }
    )
  }

  return NextResponse.json({
    success: true,
    contact,
    messages: result.messages,
    message: result.messages[result.messages.length - 1] || null,
  })
}
