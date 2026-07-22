import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

interface WhatsAppConfig {
  id: string
  business_id: string
  phone_number_id: string
  access_token: string
  verify_token: string
  auto_reply: boolean
  is_active: boolean
}

interface ConversationRow {
  id: string
  business_id: string
  customer_phone: string
  customer_name: string | null
  last_message_at: string
}

interface MessageRow {
  id: string
  conversation_id: string
  business_id: string
  customer_phone: string
  direction: string
  content: string
  message_type: string
  sent_by: string | null
  whatsapp_message_id: string | null
  created_at: string
}

export async function POST(request: Request) {
  try {
    const { conversationId, content } = await request.json()

    if (!conversationId || typeof conversationId !== 'string') {
      return NextResponse.json({ error: 'conversationId is required' }, { status: 400 })
    }

    if (!content || typeof content !== 'string' || content.trim() === '') {
      return NextResponse.json({ error: 'content is required' }, { status: 400 })
    }

    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: conversation, error: convError } = await supabase
      .from('whatsapp_conversations')
      .select('id, business_id, customer_phone')
      .eq('id', conversationId)
      .single()

    if (convError || !conversation) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
    }

    const conv = conversation as ConversationRow

    const { data: whatsappConfig, error: configError } = await supabase
      .from('whatsapp_config')
      .select('*')
      .eq('business_id', conv.business_id)
      .eq('is_active', true)
      .single()

    if (configError || !whatsappConfig) {
      return NextResponse.json({ error: 'WhatsApp configuration not found for this business' }, { status: 404 })
    }

    const config = whatsappConfig as WhatsAppConfig

    let whatsappMessageId: string | null = null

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
            to: conv.customer_phone,
            type: 'text',
            text: { body: content },
          }),
        })

        const result = await response.json()

        if (result.messages && result.messages[0]?.id) {
          whatsappMessageId = result.messages[0].id
        }
      } catch {
        // WhatsApp API call failed, message still stored locally
      }
    }

    const { data: message, error: msgError } = await supabase
      .from('whatsapp_messages')
      .insert({
        conversation_id: conversationId,
        business_id: conv.business_id,
        customer_phone: conv.customer_phone,
        direction: 'outgoing',
        content,
        message_type: 'text',
        sent_by: 'admin',
        wa_message_id: whatsappMessageId,
      })
      .select()
      .single()

    if (msgError) {
      return NextResponse.json({ error: 'Failed to save message' }, { status: 500 })
    }

    await supabase
      .from('whatsapp_conversations')
      .update({ last_message_at: new Date().toISOString() })
      .eq('id', conversationId)

    return NextResponse.json({ message: message as MessageRow }, { status: 200 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
