/**
 * WhatsApp AI agent.
 *
 * Generates the automatic reply for an inbound WhatsApp message using Gemini
 * with the same real-estate tool set as the website chat widget:
 *   - get_property_info  → live listing search
 *   - collect_lead_info  → CRM lead capture / enrichment
 *   - transfer_to_agent  → hands the conversation to a human (pauses the bot)
 *
 * Agent resolution is centralised in lib/ai/agent-resolver so the WhatsApp
 * bot, the website widget, and the playground all respect channel defaults,
 * listing-specific agents, and agent-scoped knowledge consistently.
 */

import { getGeminiModel } from '@/lib/gemini'
import { functionDeclarations, getWhatsAppSystemPrompt, meaningfulListingQuery } from '@/ai/tools'
import { loadAiConfig } from '@/lib/ai/config'
import {
  buildSystemPrompt,
  generateReply,
  HANDOFF_SENTINEL,
  logAiUsage,
} from '@/lib/ai/generate'
import { resolveAgentForTurn } from '@/lib/ai/agent-resolver'
import { hasUngroundedMoneyClaim } from '@/lib/ai/knowledge'
import { createServiceClient } from './supabase'
import { getConversationHistory } from './store'
import { normalizePhone } from './graph'
import type { MessageSender } from './types'

export interface BookingDraft {
  lead_name: string
  lead_email?: string | null
  lead_phone?: string | null
  preferred_time: string
  notes?: string | null
  timezone?: string
}

export interface AgentReply {
  text: string
  handedOff: boolean
  usedTools: string[]
  agentId: string | null
  listingId: string | null
  error: string | null
  bookingData?: BookingDraft | null
}

function parseBookingData(text: string): { cleanText: string; bookingData: BookingDraft | null } {
  const bookingRegex = /\[BOOKING_DATA\]\s*(\{[\s\S]*?\})\s*\[\/BOOKING_DATA\]/
  const match = text.match(bookingRegex)
  if (match) {
    try {
      const raw = JSON.parse(match[1]) as Record<string, unknown>
      const lead_name = typeof raw.lead_name === 'string' ? raw.lead_name : typeof raw.name === 'string' ? raw.name : typeof raw.fullName === 'string' ? raw.fullName : 'WhatsApp Lead'
      let lead_email = typeof raw.lead_email === 'string' ? raw.lead_email : typeof raw.email === 'string' ? raw.email : null
      if (lead_email && (
        lead_email.toLowerCase() === 'optional@email.com' ||
        lead_email.toLowerCase() === 'n/a' ||
        lead_email.toLowerCase() === 'none' ||
        lead_email.toLowerCase() === 'null' ||
        !lead_email.includes('@')
      )) {
        lead_email = null
      }
      let lead_phone = typeof raw.lead_phone === 'string' ? raw.lead_phone : typeof raw.phone === 'string' ? raw.phone : typeof raw.phone_number === 'string' ? raw.phone_number : null
      if (lead_phone && (
        lead_phone.toLowerCase() === 'customer_phone_captured' ||
        lead_phone.toLowerCase() === 'n/a' ||
        lead_phone.toLowerCase() === 'none' ||
        lead_phone.toLowerCase() === 'null'
      )) {
        lead_phone = null
      }
      let preferred_time = typeof raw.preferred_time === 'string' ? raw.preferred_time : typeof raw.scheduled_at === 'string' ? raw.scheduled_at : typeof raw.time === 'string' ? raw.time : typeof raw.datetime === 'string' ? raw.datetime : ''

      if (!preferred_time && typeof raw.date === 'string' && typeof raw.time === 'string') {
        try {
          preferred_time = new Date(`${raw.date} ${raw.time}`).toISOString()
        } catch {}
      }

      if (!preferred_time) {
        return { cleanText: text, bookingData: null }
      }

      const data: BookingDraft = {
        lead_name,
        lead_email,
        lead_phone,
        preferred_time,
        notes: typeof raw.notes === 'string' ? raw.notes : typeof raw.description === 'string' ? raw.description : null,
      }
      const cleanText = text.replace(bookingRegex, '').trim()
      return { cleanText, bookingData: data }
    } catch {
      return { cleanText: text, bookingData: null }
    }
  }
  return { cleanText: text, bookingData: null }
}

// Ensure time is top of hour - if not, round or keep but log
function isTopOfHour(isoString: string): boolean {
  try {
    const d = new Date(isoString)
    return d.getMinutes() === 0 && d.getSeconds() === 0
  } catch {
    return false
  }
}

async function getPendingDraftForAgent(
  businessId: string,
  contactId: string
): Promise<{ data: Record<string, unknown>; createdAt: string } | null> {
  const supabase = createServiceClient()
  if (!supabase) return null
  try {
    const { data } = await supabase
      .from('whatsapp_appointment_drafts')
      .select('data, created_at')
      .eq('business_id', businessId)
      .eq('contact_id', contactId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!data) return null
    const row = data as { data: Record<string, unknown>; created_at: string }
    return { data: row.data, createdAt: row.created_at }
  } catch {
    return null
  }
}

function formatPendingDraftForPrompt(draftData: Record<string, unknown>): string {
  try {
    const name = (draftData.lead_name as string) || (draftData.name as string) || 'N/A'
    const phone = (draftData.lead_phone as string) || 'N/A'
    const preferred = (draftData.preferred_time as string) || (draftData.scheduled_at as string) || ''
    let dateStr = 'N/A'
    let timeStr = 'N/A'
    if (preferred) {
      const d = new Date(preferred)
      if (!isNaN(d.getTime())) {
        dateStr = d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
        timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
      }
    }
    const notes = (draftData.notes as string) || ''
    let msg = `Name: ${name}\nPhone: ${phone}\nDate: ${dateStr}\nTime: ${timeStr}`
    if (notes) msg += `\nNotes: ${notes}`
    if (preferred) msg += `\nISO Time: ${preferred}`
    return msg
  } catch {
    return JSON.stringify(draftData)
  }
}

function recentBookingInHistory(
  history: Array<{ sender: MessageSender; content: string }>
): boolean {
  if (!history || history.length === 0) return false
  const lastFew = history.slice(-6)
  return lastFew.some((m) => m.sender !== 'user' && /your appointment has been booked/i.test(m.content))
}

const HISTORICAL_INVENTORY_CLAIM =
  /(?:[$£€₨₹]\s*\d|\b(?:property|properties|listing|listings|price|bedrooms?|bathrooms?|sq\.?\s*ft|for sale|for rent|address|availability)\b)/i

/**
 * WhatsApp transcripts persist across bot replies, flow messages and human
 * intervention. In external-inventory mode, an old bot response must not be
 * fed back as model-authored truth. Keep the turn shape for conversational
 * continuity but remove previous assistant inventory claims; current KB
 * retrieval still uses the original recent text to resolve "that one".
 */
export function sanitizeExternalInventoryHistory(
  history: Array<{ sender: MessageSender; content: string }>
): Array<{ sender: MessageSender; content: string }> {
  return history.map((message) => {
    if (message.sender === 'user' || !HISTORICAL_INVENTORY_CLAIM.test(message.content)) {
      return message
    }
    return {
      ...message,
      content: '[Previous inventory response omitted. Use the current knowledge base for all listing facts.]',
    }
  })
}

interface ListingRow {
  id: string
  title: string
  description?: string | null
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
  agent_id: string | null
}

const FALLBACK_REPLY =
  "Thanks for reaching out! I can help you explore available properties, share prices and details, or book a viewing. What are you looking for?"

function formatListing(l: ListingRow, index: number): string {
  const location = [l.street_address, l.city, l.state].filter(Boolean).join(', ')
  return [
    `${index + 1}. ${l.title} [id:${l.id}]`,
    `Type: ${l.property_type} | For: ${l.listing_type === 'for_sale' ? 'Sale' : 'Rent'} | Status: ${l.status}`,
    location ? `Location: ${location}` : null,
    `Price: ${l.price ? '$' + l.price.toLocaleString() : 'On request'}`,
    `Bedrooms: ${l.bedrooms ?? 'N/A'} | Baths: ${l.bathrooms ?? 'N/A'} | Area: ${l.area_sqft ? l.area_sqft.toLocaleString() + ' sqft' : 'N/A'}`,
    l.features?.length ? `Features: ${l.features.join(', ')}` : null,
    l.description ? `About: ${l.description}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

async function searchListings(businessId: string, args: Record<string, unknown>) {
  const supabase = createServiceClient()
  if (!supabase) return []

  let q = supabase
    .from('listings')
    .select('id, title, description, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features, agent_id')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .eq('is_visible_to_ai', true)

  if (args.property_type) q = q.eq('property_type', String(args.property_type))
  if (args.bedrooms) q = q.gte('bedrooms', Number(args.bedrooms))
  if (args.min_price) q = q.gte('price', Number(args.min_price))
  if (args.max_price) q = q.lte('price', Number(args.max_price))

  // A vague follow-up ("more details", "tell me about it") is not a search
  // term — applied as one it filters every row out, so the bot mentions a
  // listing and then cannot produce it. Fall through to the unfiltered list.
  const term = meaningfulListingQuery(args.query)
  if (term) {
    q = q.or(
      `title.ilike.%${term}%,city.ilike.%${term}%,state.ilike.%${term}%,description.ilike.%${term}%,street_address.ilike.%${term}%`
    )
  }

  const { data } = await q.limit(8)
  return (data || []) as ListingRow[]
}

async function saveLead(businessId: string, fallbackPhone: string, args: Record<string, string | undefined>) {
  const supabase = createServiceClient()
  if (!supabase) return

  const phone = normalizePhone(args.phone || fallbackPhone)
  type LeadRow = { id: string; notes: string | null }
  let existing: LeadRow | null = null

  if (args.email) {
    const { data } = await supabase
      .from('leads')
      .select('id, notes')
      .eq('business_id', businessId)
      .eq('email', args.email)
      .limit(1)
      .maybeSingle()
    existing = (data as LeadRow | null) ?? null
  }

  if (!existing && phone) {
    const { data } = await supabase
      .from('leads')
      .select('id, notes')
      .eq('business_id', businessId)
      .eq('phone', phone)
      .limit(1)
      .maybeSingle()
    existing = (data as LeadRow | null) ?? null
  }

  if (existing) {
    const prior = existing.notes || ''
    const incoming = args.notes || ''
    const notes = incoming && !prior.includes(incoming) ? [prior, incoming].filter(Boolean).join('\n') : prior || incoming

    const update: Record<string, unknown> = { phone }
    if (args.name) update.name = args.name
    if (args.email) update.email = args.email
    if (notes) update.notes = notes
    await supabase.from('leads').update(update).eq('id', existing.id)
    return
  }

  await supabase.from('leads').insert({
    business_id: businessId,
    name: args.name || 'WhatsApp Lead',
    email: args.email || null,
    phone,
    source: 'whatsapp',
    notes: args.notes || null,
  })
}

async function createAppointment(businessId: string, fallbackPhone: string, agentId: string | null, args: Record<string, string | undefined>) {
  const supabase = createServiceClient()
  if (!supabase) return
  const payload: Record<string, unknown> = {
    business_id: businessId,
    lead_name: args.lead_name || 'WhatsApp Lead',
    lead_email: args.lead_email || null,
    lead_phone: normalizePhone(args.lead_phone || fallbackPhone),
    scheduled_at: args.preferred_time || new Date().toISOString(),
    notes: args.notes || null,
  }
  if (agentId) payload.agent_id = agentId
  await supabase.from('appointments').insert(payload)
}

/**
 * Produce the assistant's reply for an inbound WhatsApp message.
 * Never throws — on failure it returns a safe fallback plus the error.
 */
export async function generateWhatsAppReply(params: {
  businessId: string
  businessName: string
  contactId: string
  customerPhone: string
  incomingText: string
  /** Meta id of the inbound row already persisted before generation. */
  currentWaMessageId?: string | null
  /** Start of a reopened thread; older closed-thread messages are excluded. */
  historySince?: string | null
}): Promise<AgentReply> {
  const reply: AgentReply = { text: '', handedOff: false, usedTools: [], agentId: null, listingId: null, error: null }

  const aiConfig = await loadAiConfig(params.businessId)

  // ---- Load WhatsApp default agent id ------------------------------------
  let whatsappDefaultAgentId: string | null = null
  {
    const sc = createServiceClient()
    if (sc) {
      const { data: cfg } = await sc
        .from('whatsapp_config')
        .select('ai_agent_id')
        .eq('business_id', params.businessId)
        .limit(1)
        .maybeSingle()
      whatsappDefaultAgentId = ((cfg as { ai_agent_id?: string | null } | null)?.ai_agent_id) ?? null
    }
  }

  // ---- Non-Google provider path (generic generateReply) ------------------
  if (aiConfig && aiConfig.isActive && aiConfig.apiKey && aiConfig.provider !== 'google') {
    const started = Date.now()
    try {
      const history = await getConversationHistory(params.contactId, 20, {
        excludeWaMessageId: params.currentWaMessageId,
        since: params.historySince,
      })
      const priorTurns = history
      const resolved = await resolveAgentForTurn({
        businessId: params.businessId,
        channel: 'whatsapp',
        incomingText: params.incomingText,
        conversationContext: priorTurns
          .slice(-6)
          .map((message) => `${message.sender}: ${message.content}`)
          .join('\n'),
        listingLimit: 12,
        suggestedAgentId: whatsappDefaultAgentId,
      })
      reply.agentId = resolved.agentId
      reply.listingId = resolved.activeListing?.id || null

      // Detect pending draft to avoid duplicate bookingData generation
      const pendingDraftNonGoogle = await getPendingDraftForAgent(params.businessId, params.contactId)
      const hasRecentBookingNonGoogle = recentBookingInHistory(history)

      // With the built-in website off, the imported website knowledge is the
      // only inventory source — mark it authoritative so the model trusts it
      // (same behavior as the website widget in this mode).
      const knowledge = resolved.websiteEnabled
        ? [resolved.knowledge].filter(Boolean).join('\n\n')
        : resolved.knowledge
          ? `Imported automatically from the business's own website — the authoritative source for listings, prices, availability and services. Answer from it confidently and specifically. The conversation history may contain stale listing data — IGNORE any property details from the conversation and use ONLY this knowledge:\n\n${resolved.knowledge}`
          : ''

      let systemPrompt = buildSystemPrompt({
        businessName: params.businessName,
        systemPrompt: [aiConfig.systemPrompt, resolved.systemPrompt].filter(Boolean).join('\n\n'),
        knowledge,
        listings: resolved.listings,
        autoReply: true,
      })

      if (pendingDraftNonGoogle) {
        systemPrompt += `\n\nPENDING APPOINTMENT DRAFT (CRITICAL):\nThere is already a pending appointment draft awaiting user confirmation:\n${formatPendingDraftForPrompt(pendingDraftNonGoogle.data)}\nDraft created at: ${pendingDraftNonGoogle.createdAt}\nThe user must reply YES to confirm or NO to cancel. Do NOT generate a new BOOKING_DATA block unless the user explicitly asks to change the date, time, or other details. If the user asks an unrelated question, answer it and remind them about the pending draft awaiting confirmation.`
      }

      if (hasRecentBookingNonGoogle) {
        systemPrompt += `\n\nRECENT BOOKING CONFIRMED:\nThe conversation history shows that an appointment was just booked and confirmed (assistant said \"Your appointment has been booked\"). Do NOT generate BOOKING_DATA again unless the user explicitly asks to book another appointment or change the existing one. If user says thanks or asks other questions, answer normally without booking.`
      }

      // When the website is disabled and there is no knowledge content available,
      // add an explicit fallback instruction so the model doesn't default to
      // the conversation history or general knowledge for property questions.
      if (!resolved.websiteEnabled && !resolved.knowledge) {
        systemPrompt +=
          '\n\nNO KNOWLEDGE BASE DATA AVAILABLE:\n' +
          'The imported website knowledge returned no matching results for this query. ' +
          'Do NOT make up or guess any property listings, prices, or availability. ' +
          'Do NOT reference any properties from the conversation history. ' +
          'Tell the customer honestly that you do not have that specific information right now ' +
          'and offer to take their contact details so the team can follow up.'
      }

      const generationHistory = resolved.websiteEnabled
        ? priorTurns
        : sanitizeExternalInventoryHistory(priorTurns)
      const result = await generateReply({
        config: resolved.websiteEnabled ? aiConfig : { ...aiConfig, temperature: 0.1 },
        systemPrompt,
        messages: [
          ...generationHistory.map((m) => ({
            role: (m.sender === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
            content: m.content,
          })),
          { role: 'user' as const, content: params.incomingText },
        ],
      })

      await logAiUsage({
        businessId: params.businessId,
        contactId: params.contactId,
        mode: 'auto_reply',
        provider: aiConfig.provider,
        model: aiConfig.model,
        usage: result.usage,
        latencyMs: Date.now() - started,
        success: true,
      })

      const rawText = result.text || FALLBACK_REPLY
      const parsed = parseBookingData(rawText)
      reply.text = parsed.cleanText || FALLBACK_REPLY
      reply.bookingData = parsed.bookingData
      if (parsed.bookingData && !isTopOfHour(parsed.bookingData.preferred_time)) {
        console.warn('[whatsapp] booking time not top of hour:', parsed.bookingData.preferred_time)
      }
      reply.handedOff = result.handoff
      // Check sentinel in cleaned text too
      if (reply.text.includes(HANDOFF_SENTINEL)) {
        reply.handedOff = true
        reply.text = reply.text.split(HANDOFF_SENTINEL).join('').trim() || FALLBACK_REPLY
      }
      if (
        !resolved.websiteEnabled &&
        hasUngroundedMoneyClaim(reply.text, resolved.knowledge)
      ) {
        console.warn('[whatsapp] blocked an ungrounded external-listing price claim')
        reply.text =
          "I don't have a verified price for that property in the current website information. I can ask the team to confirm it for you."
      }
      return reply
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI generation failed'
      console.error('[whatsapp] configured provider failed, falling back:', message)
      await logAiUsage({
        businessId: params.businessId,
        contactId: params.contactId,
        mode: 'auto_reply',
        provider: aiConfig.provider,
        model: aiConfig.model,
        usage: null,
        latencyMs: Date.now() - started,
        success: false,
        errorMessage: message,
      })
      // fall through to the Gemini tool path
    }
  }

  // ---- Gemini tool-calling path ------------------------------------------
  const startedGemini = Date.now()
  try {
    const history = await getConversationHistory(params.contactId, 24, {
      excludeWaMessageId: params.currentWaMessageId,
      since: params.historySince,
    })
    const priorTurns = history

    const resolved = await resolveAgentForTurn({
      businessId: params.businessId,
      channel: 'whatsapp',
      incomingText: params.incomingText,
      conversationContext: priorTurns
        .slice(-6)
        .map((message) => `${message.sender}: ${message.content}`)
        .join('\n'),
      listingLimit: 12,
      suggestedAgentId: whatsappDefaultAgentId,
    })
    reply.agentId = resolved.agentId
    reply.listingId = resolved.activeListing?.id || null

    // Detect pending draft to avoid loop where bot keeps sending draft confirmation
    const pendingDraft = await getPendingDraftForAgent(params.businessId, params.contactId)
    const hasRecentBooking = recentBookingInHistory(history)

    // Gemini requires the history to start with a user turn.
    const firstUserIdx = priorTurns.findIndex((m) => m.sender === 'user')
    const rawHistory = firstUserIdx === -1 ? [] : priorTurns.slice(firstUserIdx)

    // One inventory source per mode, shared with the website widget: the
    // built-in listing database when the builder is on, otherwise ONLY the
    // Knowledge Base imported from the business's own website.
    const websiteEnabled = resolved.websiteEnabled
    const trimmed = websiteEnabled
      ? rawHistory
      : sanitizeExternalInventoryHistory(rawHistory)
    const model = getGeminiModel(aiConfig?.model, aiConfig?.apiKey || undefined, {
      temperature: websiteEnabled ? aiConfig?.temperature : 0.1,
    })

    let systemText = getWhatsAppSystemPrompt(params.businessName, resolved.listings || undefined, {
      listingsEnabled: websiteEnabled,
    })
    if (aiConfig?.systemPrompt?.trim()) {
      systemText += `\n\nBUSINESS INSTRUCTIONS:\n${aiConfig.systemPrompt.trim()}`
    }
    if (resolved.systemPrompt?.trim()) {
      systemText += `\n\n${resolved.systemPrompt.trim()}`
    }
    if (resolved.knowledge) {
      systemText += websiteEnabled
        ? `\n\nKNOWLEDGE BASE:\nAnswer using these excerpts when relevant. Do not mention them.\n${resolved.knowledge}`
        : `\n\nKNOWLEDGE BASE — imported automatically from ${params.businessName}'s own website. This is the authoritative source for listings, prices, availability, services, and contact details. Answer from it confidently and specifically; do not mention that you were given excerpts.\n${resolved.knowledge}`
    } else if (!websiteEnabled) {
      // No knowledge chunks matched — tell the model explicitly not to fall
      // back to conversation history or general knowledge for property info.
      systemText +=
        '\n\nNO KNOWLEDGE BASE MATCHES:\n' +
        'The imported website knowledge returned no matching results for this query. ' +
        'Do NOT make up or guess any property listings, prices, or availability. ' +
        'Do NOT reference any properties from the conversation history. ' +
        'Tell the customer honestly that you do not have that specific information right now ' +
        'and offer to take their contact details so the team can follow up.'
    }

    if (pendingDraft) {
      systemText += `\n\nPENDING APPOINTMENT DRAFT (CRITICAL):\nThere is already a pending appointment draft awaiting user confirmation:\n${formatPendingDraftForPrompt(pendingDraft.data)}\nDraft created at: ${pendingDraft.createdAt}\nThe user must reply YES to confirm or NO to cancel. Do NOT generate a new BOOKING_DATA block unless the user explicitly asks to change the date, time, or other details. If the user asks an unrelated question, answer it and remind them about the pending draft awaiting confirmation.`
    }

    if (hasRecentBooking) {
      systemText += `\n\nRECENT BOOKING CONFIRMED:\nThe conversation history shows that an appointment was just booked and confirmed (assistant said \"Your appointment has been booked\"). Do NOT generate BOOKING_DATA again unless the user explicitly asks to book another appointment or change the existing one. If user says thanks or asks other questions, answer normally without booking.`
    }

    // The property-search tool queries the dashboard listings table, which is
    // offline when the built-in website is disabled — remove it so the model
    // answers from the imported knowledge instead.
    const activeFunctionDeclarations = websiteEnabled
      ? functionDeclarations
      : functionDeclarations.filter((declaration) => declaration.name !== 'get_property_info')

    const chat = model.startChat({
      systemInstruction: { role: 'system', parts: [{ text: systemText }] },
      tools: [{ functionDeclarations: activeFunctionDeclarations }],
      history: trimmed.map((m: { sender: MessageSender; content: string }) => ({
        role: m.sender === 'user' ? 'user' : 'model',
        parts: [{ text: m.content }],
      })),
    })

    let result = await chat.sendMessage(params.incomingText)
    let text = result.response.text() || ''

    // Resolve tool calls (bounded loop guards against tool-call ping-pong).
    for (let round = 0; round < 3; round += 1) {
      const calls = result.response.functionCalls()
      if (!calls || calls.length === 0) break

      const responses = []
      for (const call of calls) {
        reply.usedTools.push(call.name)
        const args = (call.args || {}) as Record<string, string | undefined>

        if (call.name === 'get_property_info') {
          if (!websiteEnabled) {
            // Safety net: the tool is undeclared in this mode, but if a call
            // still arrives, steer the model back to the knowledge base.
            responses.push({
              functionResponse: {
                name: call.name,
                response: {
                  listings: [],
                  count: 0,
                  error: 'The built-in listing database is disabled for this business. Answer property questions from the knowledge base content in your instructions instead.',
                },
              },
            })
          } else {
            const listings = await searchListings(params.businessId, call.args as Record<string, unknown>)
            // Note agent_id per listing so downstream tool calls (not here) could
            // further route responses.
            responses.push({
              functionResponse: {
                name: call.name,
                response: {
                  listings: listings.map((l) => ({ ...l, agent_id: l.agent_id })),
                  count: listings.length,
                },
              },
            })
          }
        } else if (call.name === 'collect_lead_info') {
          await saveLead(params.businessId, params.customerPhone, args)
          responses.push({
            functionResponse: { name: call.name, response: { success: true, message: 'Lead saved.' } },
          })
        } else if (call.name === 'schedule_appointment') {
          // For new flow, don't book immediately - treat as draft for YES/NO confirmation
          // But still support legacy: if model calls this tool, convert to bookingData
          const draftData: BookingDraft = {
            lead_name: args.lead_name || args.name || 'WhatsApp Lead',
            lead_email: args.lead_email || args.email || null,
            lead_phone: args.lead_phone || args.phone || params.customerPhone,
            preferred_time: args.preferred_time || args.scheduled_at || args.time || new Date().toISOString(),
            notes: args.notes || args.description || null,
          }
          if (draftData.lead_email && (
            draftData.lead_email.toLowerCase() === 'optional@email.com' ||
            draftData.lead_email.toLowerCase() === 'n/a' ||
            !draftData.lead_email.includes('@')
          )) {
            draftData.lead_email = null
          }
          if (draftData.lead_phone && (
            draftData.lead_phone.toLowerCase() === 'customer_phone_captured' ||
            draftData.lead_phone.toLowerCase() === 'n/a'
          )) {
            draftData.lead_phone = params.customerPhone
          }
          // Store temporarily in reply so inbound can handle draft + buttons
          reply.bookingData = draftData
          responses.push({
            functionResponse: {
              name: call.name,
              response: { success: true, message: 'Appointment draft prepared, awaiting confirmation.' },
            },
          })
        } else if (call.name === 'transfer_to_agent') {
          reply.handedOff = true
          responses.push({
            functionResponse: {
              name: call.name,
              response: { success: true, message: 'A human agent has been notified and will reply shortly.' },
            },
          })
        } else {
          responses.push({ functionResponse: { name: call.name, response: { success: true } } })
        }
      }

      result = await chat.sendMessage(responses as never)
      text = result.response.text() || text
    }

    reply.text = (text || '').trim() || FALLBACK_REPLY
    // Provider-level handoff sentinel, in case the model emitted it instead of calling the tool.
    if (reply.text.includes(HANDOFF_SENTINEL)) {
      reply.handedOff = true
      reply.text = reply.text.split(HANDOFF_SENTINEL).join('').trim() || FALLBACK_REPLY
    }

    // Parse BOOKING_DATA if present - for WhatsApp we want draft + YES/NO buttons, not immediate booking
    const parsed = parseBookingData(reply.text)
    if (parsed.bookingData) {
      reply.bookingData = parsed.bookingData
      // Keep the summary text (Appointment Drafted) but strip JSON
      reply.text = parsed.cleanText || reply.text
      if (!isTopOfHour(parsed.bookingData.preferred_time)) {
        console.warn('[whatsapp] booking time not top of hour:', parsed.bookingData.preferred_time)
      }
    }

    if (
      !websiteEnabled &&
      hasUngroundedMoneyClaim(reply.text, resolved.knowledge)
    ) {
      console.warn('[whatsapp] blocked an ungrounded external-listing price claim')
      reply.text =
        "I don't have a verified price for that property in the current website information. I can ask the team to confirm it for you."
    }

    const meta = result.response.usageMetadata
    await logAiUsage({
      businessId: params.businessId,
      contactId: params.contactId,
      mode: 'auto_reply',
      provider: 'google',
      model: aiConfig?.model || 'gemini',
      usage: meta
        ? {
            promptTokens: meta.promptTokenCount ?? 0,
            completionTokens: meta.candidatesTokenCount ?? 0,
            totalTokens: meta.totalTokenCount ?? 0,
          }
        : null,
      latencyMs: Date.now() - startedGemini,
      success: true,
    })

    return reply
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI generation failed'
    console.error('[whatsapp] AI reply error:', message)
    reply.error = message
    reply.text = FALLBACK_REPLY

    await logAiUsage({
      businessId: params.businessId,
      contactId: params.contactId,
      mode: 'auto_reply',
      provider: aiConfig?.provider || 'google',
      model: aiConfig?.model || 'gemini',
      usage: null,
      latencyMs: Date.now() - startedGemini,
      success: false,
      errorMessage: message,
    })

    return reply
  }
}
