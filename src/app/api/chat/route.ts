import { randomUUID } from 'node:crypto'
import { resolveClient, sessionKeyPattern } from '@/lib/crm/identity'
import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { NextResponse } from 'next/server'
import { createProviderToolChat } from '@/lib/ai/tool-chat'
import { getGeminiModel } from '@/lib/gemini'
import { functionDeclarations, getSystemPrompt, meaningfulListingQuery } from '@/ai/tools'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { loadAiConfig } from '@/lib/ai/config'
import { knowledgeContextFor } from '@/lib/ai/generate'
import { resolveAgentForTurn } from '@/lib/ai/agent-resolver'
import { knowledgeQueryForTurn } from '@/lib/ai/query'

interface ChatMessage {
  role: 'user' | 'model'
  parts: string
}

export async function POST(request: Request) {
  try {
    const {
      messages,
      sessionId,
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
    const supabase = createServiceClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 }
    )}

    const context = await resolveDeploymentBusiness(supabase, { slugs: [businessSlug] })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })
    const { id: resolvedBusinessId, slug: resolvedSlug, name: resolvedBusinessName } = context.business

    const captureSession = typeof sessionId === 'string' && sessionKeyPattern.test(sessionId) ? sessionId : randomUUID()
    const capture = (profile: Parameters<typeof resolveClient>[1]['profile']) => resolveClient(supabase, {
      businessId: resolvedBusinessId, source: 'website', eventId: captureSession, sessionId: captureSession, profile,
      listingId: typeof contextListingId === 'string' && /^[a-f0-9-]{36}$/i.test(contextListingId) ? contextListingId : undefined,
    })
    if (typeof visitorEmail === 'string' && visitorEmail.trim()) {
      await capture({ email: visitorEmail }).catch(() => console.warn('[chat] Could not save inquiry'))
    }

    const lastMessage = messages[messages.length - 1] as ChatMessage
    const priorKnowledgeTurns = messages.slice(0, -1).map((message: ChatMessage) => ({
      role: message.role === 'user' ? 'user' as const : 'assistant' as const,
      content: message.parts,
    }))
    const knowledgeQuery = knowledgeQueryForTurn(lastMessage?.parts || '', priorKnowledgeTurns)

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
        knowledgeQuery,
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
    if (aiConfig && !aiConfig.isActive) return NextResponse.json({ error: 'The AI assistant is currently disabled.' }, { status: 409 })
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
        knowledgeQuery,
        null,
        websiteEnabled
      )
    }
    if (knowledgeBlock) {
      systemExtra += websiteEnabled
        ? `\n\nKNOWLEDGE BASE:\nAnswer using these excerpts when relevant. Do not mention them.\n${knowledgeBlock}`
        : `\n\nKNOWLEDGE BASE — imported automatically from ${resolvedBusinessName}'s own website. This is the authoritative source for listings, prices, availability, services, and contact details. Answer from it confidently and specifically; do not mention that you were given excerpts. Only state listing facts explicitly present in these excerpts; never infer or fill in a missing field.\n${knowledgeBlock}`
    }
    if (systemExtra) baseSystem += systemExtra

    // When the built-in website is disabled, the listing database is offline
    // too: the property-search tool must not exist, otherwise the model
    // reports "no listings" instead of answering from the imported knowledge.
    const activeFunctionDeclarations = websiteEnabled
      ? functionDeclarations
      : functionDeclarations.filter((declaration) => declaration.name !== 'get_property_info')

    const chat = aiConfig && aiConfig.provider !== 'google'
      ? createProviderToolChat(aiConfig, baseSystem, messages.slice(0, -1), activeFunctionDeclarations)
      : getGeminiModel(aiConfig?.model, aiConfig?.apiKey || undefined).startChat({
      generationConfig: { temperature: aiConfig?.temperature ?? 0.7 },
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
          // This tool is no longer declared. The customer-confirmed booking
          // card is the website's write path.
          toolResults.push({
            name: fc.name,
            response: { success: false, message: 'Ask the customer to confirm the viewing using the booking form.' },
          })
        } else if (fc.name === 'collect_lead_info') {
          try {
            await capture(fc.args as Record<string, unknown>)
            toolResults.push({ name: fc.name, response: { success: true, message: 'Inquiry details saved.' } })
          } catch {
            toolResults.push({ name: fc.name, response: { success: false, message: 'Inquiry could not be saved.' } })
          }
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

    if (typeof sessionId !== 'string' || !sessionKeyPattern.test(sessionId)
      || typeof businessSlug !== 'string' || !businessSlug || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Valid sessionId, businessSlug, and messages are required' }, { status: 400 })
    }

    const supabase = createServiceClient()
    if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    const context = await resolveDeploymentBusiness(supabase, { slugs: [businessSlug] })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })

    const { error } = await supabase.from('chat_logs').upsert({
      business_id: context.business.id,
      session_id: sessionId,
      public_session_id: sessionId,
      messages,
      visitor_name: visitorName || null,
      visitor_email: visitorEmail || null,
      visitor_phone: visitorPhone || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'business_id,public_session_id' })
    if (error) return NextResponse.json({ error: 'Could not save conversation' }, { status: 503 })
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'Could not save conversation' }, { status: 500 })
  }
}
