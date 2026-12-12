/**
 * POST /api/whatsapp/send
 *
 * Sends an outbound message from the dashboard inbox (human agent reply).
 * Accepts either an existing `contactId` or a raw `to` phone number, in which
 * case the contact is created on the fly.
 */

import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { ensureConfigRow, getWebhookUrl } from '@/lib/whatsapp/config'
import { fetchApprovedTemplates, normalizePhone, type TemplateSendComponent } from '@/lib/whatsapp/graph'
import { interactiveMessage } from '@/lib/whatsapp/interactive'
import { customerWindowEnds, renderTemplate, templateComponents } from '@/lib/whatsapp/templates'
import { sendAndRecordText, sendAndRecordTemplate, sendAndRecordMedia, sendAndRecordInteractive } from '@/lib/whatsapp/outbound'
import { privateWhatsappMediaBucket } from '@/lib/whatsapp/media'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { isBlockedTemplate, whatsappConsent } from '@/lib/crm/consent'
import { resolveClient } from '@/lib/crm/identity'
import { markConversationRead, upsertContactDetailed } from '@/lib/whatsapp/store'
import { dispatchNewContactToFlows } from '@/lib/flows/engine'
import type { StoredContact } from '@/lib/whatsapp/types'
import type { OutboundMediaType } from '@/lib/whatsapp/graph'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface SendBody {
  requestId?: string
  replyToId?: string
  interactive?: unknown
  contactId?: string
  to?: string
  content?: string
  templateId?: string
  templateValues?: Record<string, string>
  templateName?: string
  templateLanguage?: string
  templateParameters?: string[]
  /** Attachment fields — `mediaUrl` must be publicly reachable by Meta. */
  mediaType?: OutboundMediaType
  mediaUrl?: string
  mediaPath?: string
  voice?: boolean
  filename?: string
}

const MEDIA_TYPES: OutboundMediaType[] = ['image', 'video', 'document', 'audio']

export async function POST(request: NextRequest) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  let body: SendBody
  try {
    body = (await request.json()) as SendBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (!body || typeof body !== 'object' ||
      (body.content != null && typeof body.content !== 'string') ||
      (body.to != null && typeof body.to !== 'string') ||
      (body.requestId != null && (typeof body.requestId !== 'string' ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId)))) {
    return NextResponse.json({ error: 'Invalid message request' }, { status: 400 })
  }
  let content = (body.content || '').trim()
  let components: TemplateSendComponent[] | undefined
  const isMedia = Boolean(body.mediaPath || body.mediaUrl)
  const interactive = interactiveMessage.safeParse(body.interactive)
  if (body.interactive !== undefined && (!interactive.success || isMedia || body.templateName || body.replyToId)) {
    return NextResponse.json({ error: 'Invalid interactive message' }, { status: 400 })
  }
  if ((isMedia && body.templateName) || (body.templateName && typeof body.templateName !== 'string') ||
      (body.templateValues && (typeof body.templateValues !== 'object' || Array.isArray(body.templateValues)))) {
    return NextResponse.json({ error: 'Invalid template request' }, { status: 400 })
  }

  if (body.replyToId && (isMedia || body.templateName ||
      typeof body.replyToId !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.replyToId))) {
    return NextResponse.json({ error: 'Choose a valid message to reply to with text' }, { status: 400 })
  }
  if (isMedia) {
    if (!body.mediaType || !MEDIA_TYPES.includes(body.mediaType)) {
      return NextResponse.json(
        { error: "mediaType must be one of 'image', 'video', 'document', or 'audio'" },
        { status: 400 }
      )
    }
    if (!body.mediaPath && !/^https?:\/\//i.test(body.mediaUrl || '')) {
      return NextResponse.json({ error: 'mediaUrl must be an absolute http(s) URL' }, { status: 400 })
    }
  } else if (!content && !body.templateName && !interactive.success) {
    return NextResponse.json({ error: 'Message content is required' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Resolve the contact, scoped to the caller's business.
  let contact: StoredContact | null = null
  let newContact = false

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
      if (!contact.lead_id) {
        const linked = await resolveClient(supabase, {
          businessId: auth.businessId, source: 'whatsapp', contactId: contact.id,
          eventId: 'outbound:' + contact.id, actorId: auth.userId,
        }).catch(() => null)
        if (!linked) return NextResponse.json({ error: 'Could not verify the client’s communication preferences.' }, { status: 503 })
        contact = { ...contact, lead_id: linked.lead_id }
      }
      newContact = upserted.created
    }
  }

  if (!contact) return NextResponse.json({ error: 'contactId or to is required' }, { status: 400 })

  const consent = contact.lead_id
    ? await whatsappConsent(supabase, auth.businessId, contact.lead_id)
    : { serviceBlocked: false, marketingBlocked: false }
  if (!consent) return NextResponse.json({ error: 'Could not check WhatsApp communication preferences.' }, { status: 503 })
  if (consent.serviceBlocked) return NextResponse.json({ error: 'This client opted out of WhatsApp messages.' }, { status: 403 })

  let parentProviderId: string | undefined
  if (body.replyToId) {
    const { data: parent } = await supabase.from('messages').select('wa_message_id')
      .eq('business_id', auth.businessId).eq('contact_id', contact.id)
      .eq('id', body.replyToId).maybeSingle()
    if (!parent?.wa_message_id) return NextResponse.json({ error: 'Quoted message is unavailable' }, { status: 422 })
    parentProviderId = parent.wa_message_id
  }

  const recipient = contact.phone_number || contact.wa_user_id
  if (!recipient) return NextResponse.json({ error: 'This contact has no WhatsApp address' }, { status: 422 })

  const config = await ensureConfigRow(auth.businessId, getWebhookUrl(request.nextUrl.origin))
  if (!config?.phone_number_id || !config.access_token) {
    return NextResponse.json({ error: 'WhatsApp is not configured' }, { status: 503 })
  }

  let templateCategory: string | undefined
  if (body.templateId) {
    if (!body.templateName || !config.waba_id) {
      return NextResponse.json({ error: 'Choose an approved WhatsApp template' }, { status: 400 })
    }
    const approved = await fetchApprovedTemplates(config.waba_id, config.access_token, undefined, body.templateName)
    if (!approved.ok) return NextResponse.json({ error: 'Could not verify template approval' }, { status: 502 })
    const template = approved.data?.data.find((item) =>
      item.id === body.templateId && item.status === 'APPROVED' &&
      item.name === body.templateName && item.language === body.templateLanguage
    )
    const values = body.templateValues || {}
    const validated = template && templateComponents(template, values)
    if (!template || !validated) {
      return NextResponse.json({ error: 'Template is unavailable or has incomplete parameters' }, { status: 422 })
    }
    templateCategory = template.category
    content = renderTemplate(template, values)
    components = validated
  }
  if (body.templateName && isBlockedTemplate(consent.marketingBlocked, templateCategory)) {
    return NextResponse.json({ error: 'This client opted out of WhatsApp marketing. Select a verified utility template.' }, { status: 403 })
  }

  if (!body.templateName && !(customerWindowEnds(contact.last_inbound_at) > Date.now())) {
    return NextResponse.json({ error: 'Use an approved template to start or resume this chat.' }, { status: 422 })
  }

  let mediaUrl = body.mediaUrl
  let storedMediaUrl: string | undefined
  if (body.mediaPath) {
    const prefix = `${auth.businessId}/outbound/${auth.userId}/`
    const mediaKey = typeof body.mediaPath === 'string' && body.mediaPath.startsWith(prefix)
      ? body.mediaPath.slice(prefix.length) : ''
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(mediaKey)) {
      return NextResponse.json({ error: 'Attachment is unavailable' }, { status: 404 })
    }
    const { data } = await supabase.storage.from(privateWhatsappMediaBucket).createSignedUrl(body.mediaPath, 300)
    if (!data?.signedUrl) return NextResponse.json({ error: 'Attachment could not be opened' }, { status: 404 })
    mediaUrl = data.signedUrl
    storedMediaUrl = `/api/whatsapp/media/${mediaKey}`
  }

  if (body.requestId) {
    const fingerprint = createHash('sha256').update(JSON.stringify([
      contact.id, content, body.mediaPath || body.mediaUrl, body.mediaType, body.filename, body.voice,
      body.templateName, body.templateLanguage, body.templateParameters, components, body.replyToId, interactive.data,
    ])).digest('hex')
    const { data: claim, error } = await supabase.from('whatsapp_send_attempts')
      .upsert({
        business_id: auth.businessId, contact_id: contact.id, user_id: auth.userId,
        request_id: body.requestId, fingerprint,
      }, { onConflict: 'business_id,request_id', ignoreDuplicates: true })
      .select('request_id').maybeSingle()
    if (error) return NextResponse.json({ error: 'Could not start sending' }, { status: 503 })

    if (!claim) {
      const { data: attempt } = await supabase.from('whatsapp_send_attempts').select('*')
        .eq('business_id', auth.businessId).eq('request_id', body.requestId).maybeSingle()
      if (!attempt || attempt.user_id !== auth.userId || attempt.fingerprint !== fingerprint) {
        return NextResponse.json({ error: 'Send request ID is already in use' }, { status: 409 })
      }
      if (!attempt.http_status) {
        return NextResponse.json({
          error: 'Send outcome is pending. Check the thread before sending again.',
          deliveryUnknown: true,
        }, { status: 409 })
      }
      const { data: rows, error: historyError } = attempt.message_ids.length
        ? await supabase.from('messages').select('*')
            .eq('business_id', auth.businessId).eq('contact_id', contact.id)
            .in('id', attempt.message_ids).order('timestamp').order('id')
        : { data: [], error: null }
      if (historyError) return NextResponse.json({ error: 'Could not load send result' }, { status: 503 })
      const messages = rows || []
      return NextResponse.json({
        ...(attempt.http_status === 200
          ? { success: true, message: messages.at(-1) ?? null }
          : { error: attempt.error, errorCode: attempt.error_code, deliveryUnknown: attempt.http_status === 409 }),
        messages, contact,
      }, { status: attempt.http_status })
    }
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

  if (newContact) {
    void dispatchNewContactToFlows({ businessId: auth.businessId, contactId: contact.id })
  }

  const result = interactive.success
    ? await sendAndRecordInteractive(config, {
        contactId: contact.id, to: recipient, actor: auth.userId, interactive: interactive.data,
      })
    : isMedia
    ? await sendAndRecordMedia(config, {
        contactId: contact.id,
        to: recipient,
        mediaType: body.mediaType!,
        mediaUrl: mediaUrl!,
        storedMediaUrl,
        mediaStoragePath: body.mediaPath,
        voice: body.voice === true,
        caption: content || undefined,
        filename: body.filename,
        sender: 'agent',
        senderUserId: auth.userId,
      })
    : body.templateName
    ? await sendAndRecordTemplate(config, {
        contactId: contact.id,
        to: recipient,
        templateName: body.templateName,
        languageCode: body.templateLanguage,
        bodyParameters: body.templateParameters,
        components,
        transcriptText: content || undefined,
        senderUserId: auth.userId,
      })
    : await sendAndRecordText(config, {
        contactId: contact.id,
        to: recipient,
        content,
        replyToMessageId: parentProviderId,
        sender: 'agent',
        senderUserId: auth.userId,
      })

  const resultStatus = result.ok ? 200 : result.deliveryUnknown ? 409 : 502
  const resultError = result.deliveryUnknown
    ? 'WhatsApp did not confirm delivery. Check the thread before sending again.'
    : result.error || 'Failed to send message'

  if (body.requestId) {
    const { error } = await supabase.from('whatsapp_send_attempts').update({
      http_status: resultStatus,
      message_ids: result.messages.map((message) => message.id),
      error: result.ok ? null : resultError,
      error_code: result.errorCode ?? null,
    }).eq('business_id', auth.businessId).eq('request_id', body.requestId)
    if (error) console.error('[whatsapp] could not save send outcome:', error.message)
  }

  await markConversationRead(contact.id)

  if (!result.ok) {
    return NextResponse.json(
      {
        error: resultError,
        deliveryUnknown: result.deliveryUnknown,
        errorCode: result.errorCode,
        messages: result.messages,
        contact,
      },
      { status: resultStatus }
    )
  }

  return NextResponse.json({
    success: true,
    contact,
    messages: result.messages,
    message: result.messages[result.messages.length - 1] || null,
  })
}
