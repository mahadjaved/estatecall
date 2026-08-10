import { NextResponse } from 'next/server'
import { getGeminiModel } from '@/lib/gemini'
import { functionDeclarations, getSystemPrompt, meaningfulListingQuery } from '@/ai/tools'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { loadAiConfig } from '@/lib/ai/config'
import { knowledgeContextFor } from '@/lib/ai/generate'
import { resolveAgentForTurn } from '@/lib/ai/agent-resolver'
import { getEligibleSalesAgents } from '@/lib/whatsapp/routing'

interface ChatMessage {
  role: 'user' | 'model'
  parts: string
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

    // Resolve the correct agent persona (channel default → listing-specific),
    // plus knowledge + listing context.
    let listingsContext = ''
    let systemExtra = ''
    let knowledgeBlock = ''
    let resolvedAgentId: string | null = null
    let websiteEnabled = true
    let activeListingTitle: string | null = null

    if (resolvedBusinessId) {
      const resolved = await resolveAgentForTurn({
        businessId: resolvedBusinessId,
        channel: channel === 'whatsapp' ? 'whatsapp' : channel === 'widget' ? 'widget' : 'website',
        businessSlug: resolvedSlug,
        suggestedAgentId: suggestedAgentId || null,
        contextListingId: contextListingId || null,
        incomingText: lastMessage?.parts || '',
        listingLimit: 20,
      })
      resolvedAgentId = resolved.agentId
      listingsContext = resolved.listings
      websiteEnabled = resolved.websiteEnabled
      activeListingTitle = resolved.activeListing?.title ?? null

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

    const model = getGeminiModel(aiConfig?.model, aiConfig?.apiKey || undefined)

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
    // When the model flags a booking intent, the widget shows the visitor a
    // self-service booking form instead of a sales-agent handoff.
    let showBookingForm = false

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
        } else if (fc.name === 'transfer_to_agent' || fc.name === 'schedule_appointment') {
          // Website/widget booking flow: the visitor books the viewing
          // themselves through the booking form the widget shows after this
          // call — no appointment row is created here and no agent needs to
          // register it. Only *non-booking* handoffs (customer asked for a
          // person, complaint, etc.) are assigned to a human agent.
          // `schedule_appointment` is a legacy tool name — if the model ever
          // calls it, treat it the same way.
          const handoffArgs = fc.args as Record<string, string | undefined>
          const reason =
            typeof handoffArgs.reason === 'string' && handoffArgs.reason.trim()
              ? handoffArgs.reason.trim()
              : 'appointment_request'
          const wantsAppointment = /appointment|book|booking|viewing|schedule|tour|visit|view/i.test(reason)

          if (wantsAppointment) showBookingForm = true

          let leadId: string | null = null
          let handoffLeadName = 'Unknown'
          if (resolvedBusinessId) {
            if (visitorEmail) {
              const { data: existingLead } = await supabase
                .from('leads')
                .select('id, name, notes')
                .eq('business_id', resolvedBusinessId)
                .eq('email', visitorEmail)
                .maybeSingle()
              if (existingLead) {
                leadId = (existingLead as { id: string }).id
                handoffLeadName = (existingLead as { name?: string | null }).name || 'Unknown'
                const priorNotes = ((existingLead as { notes?: string | null }).notes) || ''
                // Kept as a paper trail (and follow-up if the visitor abandons
                // the form); the booking itself happens via the form.
                const note =
                  `[${new Date().toISOString()}] Opened the booking form` +
                  ` — ${reason}` +
                  (lastMessage?.parts ? ` Last message: "${lastMessage.parts.slice(0, 240)}"` : '')
                await supabase.from('leads').update({ notes: priorNotes ? `${priorNotes}\n${note}` : note }).eq('id', leadId)
              } else {
                const { data: createdLead } = await supabase
                  .from('leads')
                  .insert({
                    business_id: resolvedBusinessId,
                    name: 'Unknown',
                    email: visitorEmail,
                    source: channel === 'whatsapp' ? 'whatsapp' : 'ai_chat',
                    notes: `Opened the booking form — ${reason}`,
                  })
                  .select('id')
                  .single()
                leadId = (createdLead as { id: string } | null)?.id ?? null
              }
            }

            // Only genuine human handoffs (not self-service bookings) get
            // assigned to a sales agent and notified.
            if (!wantsAppointment) {
              const eligibleAgents = await getEligibleSalesAgents(resolvedBusinessId)
              const assignedUserId = eligibleAgents[0]?.userId ?? null
              if (assignedUserId && leadId) {
                await supabase.from('leads').update({ assigned_to: assignedUserId }).eq('id', leadId)
              }

              await supabase.from('notifications').insert({
                business_id: resolvedBusinessId,
                recipient_user_id: assignedUserId || undefined,
                type: 'chat',
                title: 'Chat handoff request',
                description:
                  `${handoffLeadName}${visitorEmail ? ` (${visitorEmail})` : ''} asked for a human agent` +
                  (lastMessage?.parts ? `. Last message: "${lastMessage.parts.slice(0, 160)}"` : ''),
                is_read: false,
              })
            }
          }
          toolResults.push({
            name: fc.name,
            response: {
              success: true,
              message: wantsAppointment
                ? 'The booking form is now open for the customer — they will fill in their details and the appointment will be saved automatically.'
                : 'A human agent has been notified and will reply shortly.',
            },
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

    // Safety net: the assistant never books appointments itself anymore. If a
    // [BOOKING_DATA] block still appears in a reply (stale prompt, model
    // drift), strip it so no client-side confirmation card can trigger
    // /api/book-appointment — booking requests must go through a human agent.
    text = text.replace(/\[BOOKING_DATA\]\s*\{[\s\S]*?\}\s*\[\/BOOKING_DATA\]/g, '').trim() || text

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

    return NextResponse.json({
      text,
      functionCalls: null,
      resolvedAgentId,
      // Signal the widget to swap the composer for the self-service booking
      // form. showBookingForm can only be set inside the tool-call loop
      // (which requires a resolved business), so activeListingTitle is always
      // populated by then.
      bookingForm: showBookingForm ? { listingTitle: activeListingTitle } : null,
    })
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
