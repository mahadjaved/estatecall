import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

interface WhatsAppConfig {
  id: string
  business_id: string
  phone_number_id: string
  access_token: string
  is_active: boolean
}

export async function POST(request: Request) {
  try {
    const { contactId, content } = await request.json()

    if (!contactId || typeof contactId !== 'string') {
      return NextResponse.json({ error: 'contactId is required' }, { status: 400 })
    }

    if (!content || typeof content !== 'string' || content.trim() === '') {
      return NextResponse.json({ error: 'content is required' }, { status: 400 })
    }

    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: contact, error: contactError } = await supabase
      .from('contacts')
      .select('id, business_id, phone_number, name')
      .eq('id', contactId)
      .single()

    if (contactError || !contact) {
      return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
    }

    const { data: whatsappConfig, error: configError } = await supabase
      .from('whatsapp_config')
      .select('*')
      .eq('business_id', contact.business_id)
      .eq('is_active', true)
      .single()

    if (configError || !whatsappConfig) {
      return NextResponse.json({ error: 'WhatsApp configuration not found for this business' }, { status: 404 })
    }

    const config = whatsappConfig as WhatsAppConfig
    let waMessageId: string | null = null

    if (config.access_token && config.phone_number_id) {
      try {
        const response = await fetch(`https://graph.facebook.com/v18.0/${config.phone_number_id}/messages`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${config.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: contact.phone_number,
            type: 'text',
            text: { body: content },
          }),
        })

        const result = await response.json()

        if (result.messages && result.messages[0]?.id) {
          waMessageId = result.messages[0].id
        }

        if (!response.ok) {
          console.error('WhatsApp API send error:', response.status, JSON.stringify(result))
        }
      } catch (err) {
        console.error('WhatsApp API call failed:', err)
      }
    }

    const { data: message, error: msgError } = await supabase
      .from('messages')
      .insert({
        contact_id: contactId,
        business_id: contact.business_id,
        sender: 'agent',
        content,
        wa_message_id: waMessageId,
        status: waMessageId ? 'sent' : 'failed',
      })
      .select()
      .single()

    if (msgError) {
      console.error('Failed to save message:', msgError)
      return NextResponse.json({ error: 'Failed to save message' }, { status: 500 })
    }

    return NextResponse.json({ message }, { status: 200 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
