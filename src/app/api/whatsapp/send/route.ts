/**
 * POST /api/whatsapp/send
 *
 * Sends an outbound message from the dashboard inbox (human agent reply).
 * Accepts either an existing `contactId` or a raw `to` phone number, in which
 * case the contact is created on the fly.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { ensureConfigRow, getWebhookUrl } from '@/lib/whatsapp/config'
import { normalizePhone } from '@/lib/whatsapp/graph'
import { sendAndRecordText, sendAndRecordTemplate } from '@/lib/whatsapp/outbound'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { ensureLead, markConversationRead, upsertContact } from '@/lib/whatsapp/store'
import type { StoredContact } from '@/lib/whatsapp/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface SendBody {
  contactId?: string
  to?: string
  content?: string
  templateName?: string
  templateLanguage?: string
  templateParameters?: string[]
}

export async function POST(request: NextRequest) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  let body: SendBody
  try {
    body = (await request.json()) as SendBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const content = (body.content || '').trim()
  if (!content && !body.templateName) {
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
    contact = await upsertContact({ businessId: auth.businessId, phoneNumber: phone })
    if (contact) await ensureLead(auth.businessId, phone)
  }

  if (!contact) return NextResponse.json({ error: 'contactId or to is required' }, { status: 400 })

  const config = await ensureConfigRow(auth.businessId, getWebhookUrl(request.nextUrl.origin))
  if (!config) return NextResponse.json({ error: 'WhatsApp is not configured' }, { status: 503 })

  const result = body.templateName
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
