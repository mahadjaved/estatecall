import { NextResponse } from 'next/server'
import { getGeminiModel } from '@/lib/gemini'
import { functionDeclarations, getSystemPrompt, meaningfulListingQuery } from '@/ai/tools'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { loadAiConfig } from '@/lib/ai/config'
import { knowledgeContextFor } from '@/lib/ai/generate'
import {
  buildKnowledgeRetrievalQuery,
  hasUngroundedMoneyClaim,
  isInventoryKnowledgeQuery,
} from '@/lib/ai/knowledge'
import { resolveAgentForTurn } from '@/lib/ai/agent-resolver'
import { Resend } from 'resend'

interface ChatMessage {
  role: 'user' | 'model'
  parts: string
}

function getAppointmentEmailHTML(leadName: string, dateTime: string, businessName: string, timezone?: string) {
  const tz = timezone || 'UTC'
  const date = new Date(dateTime)
  const formattedDate = date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: tz })
  const formattedTime = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: tz })

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
        <tr>
          <td style="background:#1a3a2a;padding:32px 40px;text-align:center;">
            <h1 style="color:#ffffff;font-size:24px;margin:0;font-weight:700;">Appointment Confirmed</h1>
            <p style="color:rgba(255,255,255,0.7);font-size:14px;margin:8px 0 0 0;">${businessName}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;">
            <p style="font-size:16px;color:#333;margin:0 0 8px 0;">Hi ${leadName},</p>
            <p style="font-size:14px;color:#555;margin:0 0 24px 0;">Your property viewing appointment has been booked successfully. Here are the details:</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8faf9;border-radius:12px;padding:24px;margin:0 0 24px 0;">
              <tr>
                <td style="padding:8px 0;">
                  <span style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:0.5px;">Date</span><br/>
                  <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedDate}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 0;">
                  <span style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:0.5px;">Time</span><br/>
                  <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedTime}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 0;">
                  <span style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:0.5px;">Status</span><br/>
                  <span style="display:inline-block;background:#e8f5e9;color:#1a3a2a;font-size:13px;font-weight:600;padding:4px 12px;border-radius:20px;">Scheduled</span>
                </td>
              </tr>
            </table>
            <p style="font-size:13px;color:#888;margin:0;">If you need to reschedule or cancel, please contact us directly or visit your client portal.</p>
          </td>
        </tr>
        <tr>
          <td style="background:#f8faf9;padding:20px 40px;text-align:center;border-top:1px solid #eee;">
            <p style="font-size:12px;color:#aaa;margin:0;">Powered by your real estate team</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

export async function POST(request: Request) {
  try {
    const {
      messages,
      businessName,
      businessSlug,
      timezone,
      visitorEmail,
      channel = 'website',
      contextListingId = null,
      suggestedAgentId = null,
    } = await request.json()

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'messages array is required' }, { status: 400 })
    }

    // Prefer the service-role client so we can read agents/configs in all contexts.
    const supabase = createServiceClient() || (await createClient())

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 }
    )}

    let resolvedSlug = businessSlug
    let resolvedBusinessId: string | null = null
    let resolvedBusinessName = businessName || 'AI Assistant'
    let businessEmail: string | null = null

    if (!resolvedSlug) {
      const { data: firstBusiness } = await supabase
        .from('businesses')
        .select('id, slug, name, email')
        .limit(1)
        .single()
      if (firstBusiness) {
        resolvedSlug = firstBusiness.slug
        resolvedBusinessId = firstBusiness.id
        resolvedBusinessName = firstBusiness.name
        businessEmail = firstBusiness.email
      }
    } else {
      const { data: biz } = await supabase
        .from('businesses')
        .select('id, name, email')
        .eq('slug', resolvedSlug)
        .single()
      if (biz) {
        resolvedBusinessId = biz.id
        resolvedBusinessName = biz.name
        businessEmail = biz.email
      }
    }

    if (resolvedBusinessId && visitorEmail) {
      const { data: existingLead } = await supabase
        .from('leads')
        .select('id')
        .eq('business_id', resolvedBusinessId)
        .eq('email', visitorEmail)
        .single()

      if (!existingLead) {
        await supabase.from('leads').insert({
          business_id: resolvedBusinessId,
          name: 'Unknown',
          email: visitorEmail,
          source: channel === 'whatsapp' ? 'whatsapp' : 'ai_chat',
          notes: null,
        })
      }
    }

    const lastMessage = messages[messages.length - 1] as ChatMessage
    const conversationContext = messages
      .slice(Math.max(0, messages.length - 7), -1)
      .map((message: ChatMessage) => `${message.role}: ${message.parts}`)
      .join('\n')

    // Resolve the correct agent persona (channel default → listing-specific),
    // plus knowledge + listing context.
    let listingsContext = ''
    let systemExtra = ''
    let knowledgeBlock = ''
    let resolvedAgentId: string | null = null
    let websiteEnabled = true

    if (resolvedBusinessId) {
      const resolved = await resolveAgentForTurn({
        businessId: resolvedBusinessId,
        channel: channel === 'whatsapp' ? 'whatsapp' : channel === 'widget' ? 'widget' : 'website',
        businessSlug: resolvedSlug,
        suggestedAgentId: suggestedAgentId || null,
        contextListingId: contextListingId || null,
        incomingText: lastMessage?.parts || '',
        conversationContext,
        listingLimit: 20,
      })
      resolvedAgentId = resolved.agentId
      listingsContext = resolved.listings
      websiteEnabled = resolved.websiteEnabled

      if (resolved.systemPrompt) systemExtra += `\n\n${resolved.systemPrompt}`
      if (resolved.knowledge) knowledgeBlock = resolved.knowledge
    } else {
      // Fallback listing fetch — only when website is enabled
      if (resolvedBusinessId && websiteEnabled) {
        const { data: listings } = await supabase
          .from('listings')
          .select('title, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features')
          .eq('business_id', resolvedBusinessId)
          .eq('is_active', true)
          .eq('is_visible_to_ai', true)
          .order('is_featured', { ascending: false })
          .limit(20)

        if (listings && listings.length > 0) {
          const listingRows = listings as Array<{
            title: string; property_type: string; listing_type: string; status: string
            street_address: string | null; city: string | null; state: string | null
            price: number | null; bedrooms: number | null; bathrooms: number | null
            area_sqft: number | null; features: string[] | null
          }>
          listingsContext = listingRows.map((l, i) =>
            `${i + 1}. ${l.title} | ${l.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'} | ${l.status} | ${l.property_type} | ${l.street_address || ''} ${l.city || ''} ${l.state || ''} | Price: ${l.price ? '$' + l.price.toLocaleString() : 'TBD'} | Beds: ${l.bedrooms ?? 'N/A'} | Baths: ${l.bathrooms ?? 'N/A'} | Area: ${l.area_sqft ? l.area_sqft + ' sqft' : 'N/A'} | Features: ${l.features?.join(', ') || 'None'}`
          ).join('\n')
        }
      }
    }

    // Always append the business's own AI config instructions + any knowledge
    // the resolver didn't already add (for non-resolved paths).
    const aiConfig = resolvedBusinessId ? await loadAiConfig(resolvedBusinessId) : null
    let baseSystem = getSystemPrompt(
      resolvedBusinessName,
      listingsContext || undefined,
      timezone || undefined,
      { listingsEnabled: websiteEnabled }
    )
    if (aiConfig?.systemPrompt?.trim()) {
      systemExtra += `\n\nBUSINESS INSTRUCTIONS:\n${aiConfig.systemPrompt.trim()}`
    }
    if (!knowledgeBlock && aiConfig) {
      knowledgeBlock = await knowledgeContextFor(
        aiConfig,
        lastMessage?.parts || '',
        null,
        websiteEnabled
      )
    }
    if (knowledgeBlock) {
      systemExtra += websiteEnabled
        ? `\n\nKNOWLEDGE BASE:\nAnswer using these excerpts when relevant. Do not mention them.\n${knowledgeBlock}`
        : `\n\nKNOWLEDGE BASE — imported automatically from ${resolvedBusinessName}'s own website. This is the authoritative source for listings, prices, availability, services, and contact details. Answer from it confidently and specifically; do not mention that you were given excerpts.\n${knowledgeBlock}`
    }
    if (systemExtra) baseSystem += systemExtra

    // When the built-in website is disabled, the listing database is offline
    // too: the property-search tool must not exist, otherwise the model
    // reports "no listings" instead of answering from the imported knowledge.
    const activeFunctionDeclarations = websiteEnabled
      ? functionDeclarations
      : functionDeclarations.filter((declaration) => declaration.name !== 'get_property_info')

    const model = getGeminiModel(aiConfig?.model, aiConfig?.apiKey || undefined, {
      // External-site inventory is retrieved text, not a database tool result.
      // Keep factual listing answers deterministic instead of using Gemini's
      // comparatively creative default temperature.
      temperature: websiteEnabled ? aiConfig?.temperature : 0.1,
    })

    const chat = model.startChat({
      systemInstruction: {
        role: 'system',
        parts: [{ text: baseSystem }],
      },
      tools: [{ functionDeclarations: activeFunctionDeclarations }],
      history: messages.slice(0, -1).map((m: ChatMessage) => ({
        role: m.role,
        parts: [{ text: m.parts }],
      })),
    })

    const result = await chat.sendMessage(lastMessage.parts)

    const response = result.response
    const functionCalls = response.functionCalls()
    let text = response.text()

    if (functionCalls && functionCalls.length > 0) {
      const toolResults: { name: string; response: Record<string, unknown> }[] = []

      for (const fc of functionCalls) {
        if (fc.name === 'get_property_info') {
          if (resolvedBusinessId && websiteEnabled) {
            let q = supabase
              .from('listings')
              .select('id, title, description, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features, agent_id')
              .eq('business_id', resolvedBusinessId)
              .eq('is_active', true)
              .eq('is_visible_to_ai', true)

            const args = fc.args as Record<string, string | number | undefined>
            if (args.property_type) q = q.eq('property_type', String(args.property_type))
            if (args.bedrooms) q = q.gte('bedrooms', Number(args.bedrooms))
            if (args.min_price) q = q.gte('price', Number(args.min_price))
            if (args.max_price) q = q.lte('price', Number(args.max_price))
            // A vague follow-up ("more details") is not a search term — using
            // it as one filters every row out. Fall through to the unfiltered
            // list instead of returning nothing.
            const term = meaningfulListingQuery(args.query)
            if (term) q = q.or(`title.ilike.%${term}%,city.ilike.%${term}%,description.ilike.%${term}%,street_address.ilike.%${term}%`)

            const { data: listings } = await q.limit(10)

            toolResults.push({
              name: fc.name,
              response: { listings: listings || [], count: listings?.length || 0 },
            })
          } else {
            toolResults.push({
              name: fc.name,
              response: {
                listings: [],
                count: 0,
                error: 'The built-in listing database is disabled for this business. Answer property questions from the knowledge base content in your instructions instead.',
              },
            })
          }
        } else if (fc.name === 'schedule_appointment') {
          if (resolvedBusinessId) {
            const args = fc.args as Record<string, string | undefined>
            const lead_name = typeof args.lead_name === 'string' && args.lead_name.trim() ? args.lead_name.trim() : typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'AI Chat Lead'
            let lead_email = typeof args.lead_email === 'string' ? args.lead_email.trim() : typeof args.email === 'string' ? args.email.trim() : null
            if (lead_email && (lead_email.toLowerCase() === 'optional@email.com' || lead_email.toLowerCase() === 'n/a' || !lead_email.includes('@'))) {
              lead_email = null
            }
            let lead_phone = typeof args.lead_phone === 'string' ? args.lead_phone.trim() : typeof args.phone === 'string' ? args.phone.trim() : null
            if (lead_phone && (lead_phone.toLowerCase() === 'customer_phone_captured' || lead_phone.toLowerCase() === 'n/a')) {
              lead_phone = null
            }
            const scheduled_at = args.preferred_time || args.scheduled_at || args.time || new Date().toISOString()
            const notes = args.notes || args.description || null

            const insertData: Record<string, unknown> = {
              business_id: resolvedBusinessId,
              lead_name,
              lead_email,
              lead_phone,
              scheduled_at,
              notes,
              status: 'scheduled',
            }
            if (resolvedAgentId) insertData.agent_id = resolvedAgentId
            const { data: appointment } = await supabase.from('appointments').insert(insertData).select().single()

            if (appointment && lead_email && process.env.RESEND_API_KEY) {
              const appointmentTimezone = args.timezone || timezone || undefined
              try {
                await new Resend(process.env.RESEND_API_KEY).emails.send({
                  from: `${resolvedBusinessName} <onboarding@resend.dev>`,
                  to: lead_email,
                  subject: `Appointment Confirmed - ${resolvedBusinessName}`,
                  html: getAppointmentEmailHTML(
                    lead_name,
                    scheduled_at,
                    resolvedBusinessName,
                    appointmentTimezone
                  ),
                })
              } catch {
                // Email send failed, appointment still created
              }
            }
          }
          toolResults.push({
            name: fc.name,
            response: { success: true, message: 'Appointment request received. Our team will confirm shortly.' },
          })
        } else if (fc.name === 'collect_lead_info') {
          if (resolvedBusinessId) {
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

            if (!existingLead && leadArgs.name) {
              const { data } = await supabase
                .from('leads')
                .select('id, notes')
                .eq('business_id', resolvedBusinessId)
                .ilike('name', leadArgs.name)
                .order('created_at', { ascending: false })
                .limit(1)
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
              if (mergedNotes) updateData.notes = mergedNotes

              await supabase.from('leads').update(updateData).eq('id', existingLead.id)
            } else {
              await supabase.from('leads').insert({
                business_id: resolvedBusinessId,
                name: leadArgs.name || 'Unknown',
                email: leadArgs.email || null,
                phone: leadArgs.phone || null,
                source: channel === 'whatsapp' ? 'whatsapp' : 'ai_chat',
                notes: leadArgs.notes || null,
              })
            }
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

      text = followUpResult.response.text() || text || ''
    }

    const externalInventoryQuestion =
      !websiteEnabled &&
      isInventoryKnowledgeQuery(
        buildKnowledgeRetrievalQuery(lastMessage?.parts || '', conversationContext)
      )
    if (
      externalInventoryQuestion &&
      text &&
      hasUngroundedMoneyClaim(text, knowledgeBlock)
    ) {
      console.warn('[chat] blocked an ungrounded external-listing price claim')
      text =
        "I don't have a verified price for that property in the current website information. I can have the team confirm it for you."
    }

    if (!text || text.trim() === '') {
      const userMsg = lastMessage.parts.toLowerCase()
      const propertyKeywords = ['house', 'apartment', 'listing', 'property', 'properties', 'rent', 'sale', 'bedroom', 'bed', 'bath', 'buy', 'sell', 'price', 'available', 'show me', 'looking for', 'have any', 'inventory']
      const isPropertyIntent = propertyKeywords.some(kw => userMsg.includes(kw))

      if (isPropertyIntent && resolvedBusinessId && websiteEnabled) {
        const { data: fallbackListings } = await supabase
          .from('listings')
          .select('title, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features')
          .eq('business_id', resolvedBusinessId)
          .eq('is_active', true)
          .eq('is_visible_to_ai', true)
          .or(`title.ilike.%${lastMessage.parts}%,city.ilike.%${lastMessage.parts}%,description.ilike.%${lastMessage.parts}%,street_address.ilike.%${lastMessage.parts}%`)
          .limit(5)

        if (fallbackListings && fallbackListings.length > 0) {
          if (fallbackListings.length === 1) {
            const l = fallbackListings[0] as Record<string, unknown>
            const title = l.title || 'Untitled'
            const type = l.property_type || 'property'
            const forType = l.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'
            const location = [l.street_address, l.city, l.state].filter(Boolean).join(', ')
            const price = l.price ? `$${Number(l.price).toLocaleString()}` : 'TBD'
            const beds = l.bedrooms ?? 'N/A'
            const baths = l.bathrooms ?? 'N/A'
            const area = l.area_sqft ? `${l.area_sqft} sqft` : 'N/A'
            const features = Array.isArray(l.features) ? l.features.join(', ') : ''
            const listingText = `${title}\nType: ${type} | ${forType} | ${l.status || 'Available'}\nLocation: ${location}\nPrice: ${price}\nBedrooms: ${beds} | Baths: ${baths} | Area: ${area}${features ? '\nFeatures: ' + features : ''}`
            text = `${listingText}\n\nWould you like to schedule a viewing or need more details?`
          } else {
            // Summarize instead of dumping all
            const city = (fallbackListings[0] as Record<string, unknown>).city as string || ''
            const count = fallbackListings.length
            // Extract short titles for teaser
            const teaser = fallbackListings.slice(0, 3).map((r: Record<string, unknown>) => r.title as string).filter(Boolean).join(', ')
            const locationHint = city ? ` in ${city}` : ''
            text = `Yes, we have ${count} listings available${locationHint}${teaser ? ` including ${teaser}` : ''}. Would you like details on any specific one? Just tell me which one you're interested in or ask for more details.`
          }
        } else {
          text = "I searched our listings but couldn't find any that match your criteria. Could you tell me more about what you're looking for? For example, the type of property, preferred location, or your budget range."
        }
      } else if (isPropertyIntent && !websiteEnabled) {
        // Website is disabled — the bot only has Knowledge Base data.
        // A generic prompt works because the Knowledge Base content was
        // already injected into the system prompt above.
        text = "I'd be happy to help you with property information. Could you tell me more about what you're looking for — the type of property, preferred location, or your budget range?"
      } else {
        text = "I'm here to help you find the perfect property! You can ask me about available listings, property prices, schedule viewings, or anything else related to real estate."
      }
    }

    return NextResponse.json({ text, functionCalls: null, resolvedAgentId })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error'
    console.error('[chat] error:', message)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  try {
    const { sessionId, businessSlug, messages, visitorName, visitorEmail, visitorPhone } = await request.json()

    if (!sessionId || !businessSlug || !messages) {
      return NextResponse.json({ error: 'sessionId, businessSlug, and messages are required' }, { status: 400 }
    )}

    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 }
    )}

    const { data: biz } = await supabase
      .from('businesses')
      .select('id')
      .eq('slug', businessSlug)
      .single()

    if (!biz) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404 }
    )}

    const { data: existing } = await supabase
      .from('chat_logs')
      .select('id')
      .eq('session_id', sessionId)
      .eq('business_id', biz.id)
      .single()

    if (existing) {
      await supabase
        .from('chat_logs')
        .update({
          messages,
          visitor_name: visitorName || undefined,
          visitor_email: visitorEmail || undefined,
          visitor_phone: visitorPhone || undefined,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
    } else {
      await supabase.from('chat_logs').insert({
        business_id: biz.id,
        session_id: sessionId,
        visitor_name: visitorName || null,
        visitor_email: visitorEmail || null,
        visitor_phone: visitorPhone || null,
        messages,
      })
    }

    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ success: true })
  }
}
