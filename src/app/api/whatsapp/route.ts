import { NextRequest, NextResponse } from 'next/server'
import { getGeminiModel } from '@/lib/gemini'
import { functionDeclarations, getWhatsAppSystemPrompt } from '@/ai/tools'
import { createClient } from '@/lib/supabase/server'

interface WhatsAppTextMessage {
  from: string
  id: string
  timestamp: string
  type: 'text'
  text: { body: string }
}

interface WhatsAppContact {
  profile: { name: string }
  wa_id: string
}

interface WhatsAppChange {
  field: string
  value: {
    messaging_product: string
    metadata: {
      display_phone_number: string
      phone_number_id: string
    }
    contacts?: WhatsAppContact[]
    messages?: WhatsAppTextMessage[]
  }
}

interface WhatsAppEntry {
  id: string
  changes: WhatsAppChange[]
}

interface WhatsAppPayload {
  object: string
  entry: WhatsAppEntry[]
}

interface WhatsAppConfig {
  id: string
  business_id: string
  phone_number_id: string
  access_token: string
  verify_token: string
  auto_reply: boolean
  is_active: boolean
}

interface ListingRow {
  title: string
  property_type: string
  listing_type: string
  status: string
  street_address: string | null
  city: string | null
  state: string | null
  price: number | null
  bedrooms: number | null
  bathrooms: number | null
  area_sqft: number | null
  features: string[] | null
}

async function sendWhatsAppMessage(phoneNumberId: string, accessToken: string, to: string, text: string) {
  const res = await fetch(`https://graph.facebook.com/v18.0/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text },
    }),
  })
  const body = await res.json()
  if (!res.ok) {
    console.error('WhatsApp send failed:', res.status, JSON.stringify(body))
  }
  return body
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const mode = searchParams.get('hub.mode')
  const verifyToken = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')

  if (mode === 'subscribe' && verifyToken && challenge) {
    const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN || 'estatecall_verify'
    if (verifyToken === expectedToken) {
      return new NextResponse(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      })
    }
    const supabase = await createClient()
    if (supabase) {
      const { data: config } = await supabase
        .from('whatsapp_config')
        .select('id')
        .eq('verify_token', verifyToken)
        .single()
      if (config) {
        return new NextResponse(challenge, {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        })
      }
    }
  }

  return new NextResponse('Forbidden', { status: 403 })
}

export async function POST(request: NextRequest) {
  try {
    const payload: WhatsAppPayload = await request.json()
    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    for (const entry of payload.entry) {
      for (const change of entry.changes) {
        if (change.field !== 'messages') continue

        const phoneNumberId = change.value.metadata.phone_number_id
        const { data: whatsappConfig } = await supabase
          .from('whatsapp_config')
          .select('*')
          .eq('phone_number_id', phoneNumberId)
          .eq('is_active', true)
          .single()

        if (!whatsappConfig) continue

        const config = whatsappConfig as WhatsAppConfig
        const messages = change.value.messages || []
        const contacts = change.value.contacts || []

        for (const message of messages) {
          if (message.type !== 'text') continue

          const customerPhone = message.from
          const contact = contacts.find((c) => c.wa_id === customerPhone)
          const customerName = contact?.profile?.name || null
          const text = message.text.body

          let conversationId: string

          const { data: existingConversation } = await supabase
            .from('whatsapp_conversations')
            .select('id')
            .eq('business_id', config.business_id)
            .eq('customer_phone', customerPhone)
            .single()

          if (existingConversation) {
            conversationId = existingConversation.id
            await supabase
              .from('whatsapp_conversations')
              .update({
                last_message_at: new Date().toISOString(),
                customer_name: customerName || undefined,
              })
              .eq('id', conversationId)
          } else {
            const { data: newConversation } = await supabase
              .from('whatsapp_conversations')
              .insert({
                business_id: config.business_id,
                customer_phone: customerPhone,
                customer_name: customerName,
                last_message_at: new Date().toISOString(),
              })
              .select('id')
              .single()
            conversationId = newConversation!.id
          }

          await supabase.from('whatsapp_messages').insert({
            conversation_id: conversationId,
            business_id: config.business_id,
            customer_phone: customerPhone,
            direction: 'incoming',
            content: text,
            message_type: 'text',
            wa_message_id: message.id,
          })

          if (config.auto_reply) {
            const { data: business } = await supabase
              .from('businesses')
              .select('id, name')
              .eq('id', config.business_id)
              .single()

            const businessName = business?.name || 'EstateCall AI'
            const resolvedBusinessId = config.business_id

            const { data: existingLead } = await supabase
              .from('leads')
              .select('id')
              .eq('business_id', resolvedBusinessId)
              .eq('phone', customerPhone)
              .single()

            if (!existingLead) {
              await supabase.from('leads').insert({
                business_id: resolvedBusinessId,
                name: customerName || 'Unknown',
                phone: customerPhone,
                source: 'whatsapp',
                notes: null,
              })
            } else if (customerName) {
              await supabase.from('leads').update({ name: customerName }).eq('id', existingLead.id)
            }

            let listingsContext = ''
            const { data: listings } = await supabase
              .from('listings')
              .select('title, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features')
              .eq('business_id', resolvedBusinessId)
              .eq('is_active', true)
              .eq('is_visible_to_ai', true)
              .order('is_featured', { ascending: false })
              .limit(20)

            if (listings && listings.length > 0) {
              const listingRows = listings as ListingRow[]
              listingsContext = listingRows.map((l, i) =>
                `${i + 1}. ${l.title} | ${l.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'} | ${l.status} | ${l.property_type} | ${l.street_address || ''} ${l.city || ''} ${l.state || ''} | Price: ${l.price ? '$' + l.price.toLocaleString() : 'TBD'} | Beds: ${l.bedrooms ?? 'N/A'} | Baths: ${l.bathrooms ?? 'N/A'} | Area: ${l.area_sqft ? l.area_sqft + ' sqft' : 'N/A'} | Features: ${l.features?.join(', ') || 'None'}`
              ).join('\n')
            }

            const { data: conversationMessages } = await supabase
              .from('whatsapp_messages')
              .select('direction, content')
              .eq('business_id', resolvedBusinessId)
              .eq('customer_phone', customerPhone)
              .order('created_at', { ascending: true })
              .limit(50)

            const history = (conversationMessages || []).map((m: { direction: string; content: string }) => ({
              role: m.direction === 'incoming' ? 'user' : 'model',
              parts: [{ text: m.content }],
            }))

            const model = getGeminiModel()
            const chat = model.startChat({
              systemInstruction: {
                role: 'system',
                parts: [{ text: getWhatsAppSystemPrompt(businessName, listingsContext || undefined) }],
              },
              tools: [{ functionDeclarations }],
              history: history.slice(0, -1),
            })

            const lastMsg = history[history.length - 1]
            const result = await chat.sendMessage(lastMsg?.parts?.[0]?.text || text)

            const response = result.response
            const functionCalls = response.functionCalls()
            let replyText = response.text()

            if (functionCalls && functionCalls.length > 0) {
              const toolResults: { name: string; response: Record<string, unknown> }[] = []

              for (const fc of functionCalls) {
                if (fc.name === 'get_property_info') {
                  let q = supabase
                    .from('listings')
                    .select('title, description, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features')
                    .eq('business_id', resolvedBusinessId)
                    .eq('is_active', true)
                    .eq('is_visible_to_ai', true)

                  const args = fc.args as Record<string, string | number | undefined>
                  if (args.property_type) q = q.eq('property_type', String(args.property_type))
                  if (args.bedrooms) q = q.gte('bedrooms', Number(args.bedrooms))
                  if (args.min_price) q = q.gte('price', Number(args.min_price))
                  if (args.max_price) q = q.lte('price', Number(args.max_price))
                  if (args.query) q = q.or(`title.ilike.%${args.query}%,city.ilike.%${args.query}%,description.ilike.%${args.query}%,street_address.ilike.%${args.query}%`)

                  const { data: foundListings } = await q.limit(10)
                  toolResults.push({
                    name: fc.name,
                    response: { listings: foundListings || [], count: foundListings?.length || 0 },
                  })
                } else if (fc.name === 'schedule_appointment') {
                  const args = fc.args as Record<string, string | undefined>
                  await supabase.from('appointments').insert({
                    business_id: resolvedBusinessId,
                    lead_name: args.lead_name || 'Unknown',
                    lead_email: args.lead_email || null,
                    lead_phone: args.lead_phone || customerPhone,
                    scheduled_at: args.preferred_time || new Date().toISOString(),
                    notes: args.notes || null,
                  })
                  toolResults.push({
                    name: fc.name,
                    response: { success: true, message: 'Appointment request received. Our team will confirm shortly.' },
                  })
                } else if (fc.name === 'collect_lead_info') {
                  const leadArgs = fc.args as Record<string, string | undefined>
                  let existingLead = null

                  if (leadArgs.email) {
                    const { data } = await supabase
                      .from('leads')
                      .select('id, notes')
                      .eq('business_id', resolvedBusinessId)
                      .eq('email', leadArgs.email)
                      .single()
                    existingLead = data
                  }

                  if (!existingLead && leadArgs.phone) {
                    const { data } = await supabase
                      .from('leads')
                      .select('id, notes')
                      .eq('business_id', resolvedBusinessId)
                      .eq('phone', leadArgs.phone)
                      .single()
                    existingLead = data
                  }

                  if (!existingLead) {
                    const { data } = await supabase
                      .from('leads')
                      .select('id, notes')
                      .eq('business_id', resolvedBusinessId)
                      .eq('phone', customerPhone)
                      .single()
                    existingLead = data
                  }

                  if (existingLead) {
                    const existingNotes = existingLead.notes || ''
                    const newNotes = leadArgs.notes || ''
                    const mergedNotes = existingNotes && newNotes
                      ? existingNotes.includes(newNotes) ? existingNotes : `${existingNotes}\n${newNotes}`
                      : newNotes || existingNotes

                    const updateData: Record<string, unknown> = {}
                    if (leadArgs.name) updateData.name = leadArgs.name
                    if (leadArgs.email) updateData.email = leadArgs.email
                    if (leadArgs.phone) updateData.phone = leadArgs.phone
                    if (!leadArgs.phone) updateData.phone = customerPhone
                    if (mergedNotes) updateData.notes = mergedNotes

                    await supabase.from('leads').update(updateData).eq('id', existingLead.id)
                  } else {
                    await supabase.from('leads').insert({
                      business_id: resolvedBusinessId,
                      name: leadArgs.name || 'Unknown',
                      email: leadArgs.email || null,
                      phone: leadArgs.phone || customerPhone,
                      source: leadArgs.source || 'whatsapp',
                      notes: leadArgs.notes || null,
                    })
                  }
                  toolResults.push({
                    name: fc.name,
                    response: { success: true, message: 'Lead information saved.' },
                  })
                } else {
                  toolResults.push({
                    name: fc.name,
                    response: { message: 'Function executed' },
                  })
                }
              }

              const followUpResult = await chat.sendMessage(
                toolResults.map((tr) => ({
                  functionResponse: {
                    name: tr.name,
                    response: tr.response,
                  },
                })) as never
              )

              replyText = followUpResult.response.text() || replyText || ''
            }

            if (!replyText || replyText.trim() === '') {
              replyText = "I'm here to help you find the perfect property! You can ask me about available listings, property prices, schedule viewings, or anything else related to real estate."
            }

            if (config.access_token) {
              await sendWhatsAppMessage(phoneNumberId, config.access_token, customerPhone, replyText)
            }

            await supabase.from('whatsapp_messages').insert({
              conversation_id: conversationId,
              business_id: resolvedBusinessId,
              customer_phone: customerPhone,
              direction: 'outgoing',
              content: replyText,
              message_type: 'text',
              sent_by: 'bot',
            })
          }
        }
      }
    }

    return new NextResponse('OK', { status: 200 })
  } catch (err) {
    console.error('WhatsApp webhook error:', err)
    return new NextResponse('OK', { status: 200 })
  }
}
