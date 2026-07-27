/**
 * POST /api/whatsapp/send
 *
 * Sends an outbound message from the dashboard inbox (human agent reply).
 * Accepts either an existing `contactId` or a raw `to` phone number, in which
 * case the contact is created on the fly.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { requireRole, isDenied } from '@/lib/business/require-role'
import { ensureConfigRow, getWebhookUrl } from '@/lib/whatsapp/config'
import { normalizePhone } from '@/lib/whatsapp/graph'
import { sendAndRecordText, sendAndRecordTemplate, sendAndRecordMedia } from '@/lib/whatsapp/outbound'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { ensureLead, markConversationRead, upsertContactDetailed } from '@/lib/whatsapp/store'
import { dispatchNewContactToFlows } from '@/lib/flows/engine'
import type { StoredContact } from '@/lib/whatsapp/types'
import type { OutboundMediaType } from '@/lib/whatsapp/graph'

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
}

const MEDIA_TYPES: OutboundMediaType[] = ['image', 'video', 'document', 'audio']

export async function POST(request: NextRequest) {
  const auth = await requireRole('agent')
  if (isDenied(auth)) return auth.response

  let body: SendBody
  try {
    body = (await request.json()) as SendBody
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
    if (!contact) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
  } else if (body.to) {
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

  const config = await ensureConfigRow(auth.businessId, getWebhookUrl(request.nextUrl.origin))
  if (!config) return NextResponse.json({ error: 'WhatsApp is not configured' }, { status: 503 })

  const result = isMedia
    ? await sendAndRecordMedia(config, {
        contactId: contact.id,
        to: contact.phone_number,
        mediaType: body.mediaType!,
        mediaUrl: body.mediaUrl!,
        caption: content || undefined,
        filename: body.filename,
        sender: 'agent',
      })
    : body.templateName
    ? await sendAndRecordTemplate(config, {
        contactId: contact.id,
        to: contact.phone_number,
        templateName: body.templateName,
        languageCode: body.templateLanguage,
        bodyParameters: body.templateParameters,
        transcriptText: content || undefined,
      })
    : await sendAndRecordText(config, {
        contactId: contact.id,
        to: contact.phone_number,
        content,
        sender: 'agent',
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
