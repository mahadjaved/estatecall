/**
 * WhatsApp AI agent.
 *
 * Generates the automatic reply for an inbound WhatsApp message using Gemini
 * with the same real-estate tool set as the website chat widget:
 *   - get_property_info  → live listing search
 *   - collect_lead_info  → CRM lead capture / enrichment
 *   - transfer_to_agent  → hands the conversation to a human (pauses the bot)
 */

import { getGeminiModel } from '@/lib/gemini'
import { functionDeclarations, getWhatsAppSystemPrompt } from '@/ai/tools'
import { loadAiConfig } from '@/lib/ai/config'
import {
  buildSystemPrompt,
  generateReply,
  knowledgeContextFor,
  logAiUsage,
} from '@/lib/ai/generate'
import { createServiceClient } from './supabase'
import { getConversationHistory } from './store'
import { normalizePhone } from './graph'
import type { MessageSender } from './types'

export interface AgentReply {
  text: string
  handedOff: boolean
  usedTools: string[]
  error: string | null
}

interface ListingRow {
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
}

const FALLBACK_REPLY =
  "Thanks for reaching out! I can help you explore available properties, share prices and details, or book a viewing. What are you looking for?"

function formatListing(l: ListingRow, index: number): string {
  const location = [l.street_address, l.city, l.state].filter(Boolean).join(', ')
  return [
    `${index + 1}. ${l.title}`,
    `Type: ${l.property_type} | For: ${l.listing_type === 'for_sale' ? 'Sale' : 'Rent'} | Status: ${l.status}`,
    location ? `Location: ${location}` : null,
    `Price: ${l.price ? '$' + l.price.toLocaleString() : 'On request'}`,
    `Bedrooms: ${l.bedrooms ?? 'N/A'} | Bathrooms: ${l.bathrooms ?? 'N/A'} | Area: ${l.area_sqft ? l.area_sqft.toLocaleString() + ' sqft' : 'N/A'}`,
    l.features?.length ? `Features: ${l.features.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

async function loadListingsContext(businessId: string): Promise<string> {
  const supabase = createServiceClient()
  if (!supabase) return ''

  const { data } = await supabase
    .from('listings')
    .select('title, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .eq('is_visible_to_ai', true)
    .order('is_featured', { ascending: false })
    .limit(15)

  if (!data || data.length === 0) return ''
  return (data as ListingRow[]).map(formatListing).join('\n\n')
}

async function searchListings(businessId: string, args: Record<string, unknown>) {
  const supabase = createServiceClient()
  if (!supabase) return []

  let q = supabase
    .from('listings')
    .select('title, description, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .eq('is_visible_to_ai', true)

  if (args.property_type) q = q.eq('property_type', String(args.property_type))
  if (args.bedrooms) q = q.gte('bedrooms', Number(args.bedrooms))
  if (args.min_price) q = q.gte('price', Number(args.min_price))
  if (args.max_price) q = q.lte('price', Number(args.max_price))

  if (args.query) {
    const term = String(args.query).replace(/[%_'"(),]/g, ' ').trim()
    if (term) {
      q = q.or(
        `title.ilike.%${term}%,city.ilike.%${term}%,state.ilike.%${term}%,description.ilike.%${term}%,street_address.ilike.%${term}%`
      )
    }
  }

  const { data } = await q.limit(8)
  return data || []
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

async function createAppointment(businessId: string, fallbackPhone: string, args: Record<string, string | undefined>) {
  const supabase = createServiceClient()
  if (!supabase) return
  await supabase.from('appointments').insert({
    business_id: businessId,
    lead_name: args.lead_name || 'WhatsApp Lead',
    lead_email: args.lead_email || null,
    lead_phone: normalizePhone(args.lead_phone || fallbackPhone),
    scheduled_at: args.preferred_time || new Date().toISOString(),
    notes: args.notes || null,
  })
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
}): Promise<AgentReply> {
  const reply: AgentReply = { text: '', handedOff: false, usedTools: [], error: null }

  // The AI Agent suite owns provider selection. When a business has configured
  // a non-Google provider (or a Google key without function-calling needs), use
  // it directly; the Gemini tool-calling path below stays the default because
  // it can search listings and capture leads via function calls.
  const aiConfig = await loadAiConfig(params.businessId)

  if (aiConfig && aiConfig.isActive && aiConfig.apiKey && aiConfig.provider !== 'google') {
    const started = Date.now()
    try {
      const history = await getConversationHistory(params.contactId, 20)
      const priorTurns = history.slice(0, -1)
      const knowledge = await knowledgeContextFor(aiConfig, params.incomingText)
      const listings = await loadListingsContext(params.businessId)

      const systemPrompt = buildSystemPrompt({
        businessName: params.businessName,
        systemPrompt: aiConfig.systemPrompt,
        knowledge,
        listings,
        autoReply: true,
      })

      const result = await generateReply({
        config: aiConfig,
        systemPrompt,
        messages: [
          ...priorTurns.map((m) => ({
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

      reply.text = result.text || FALLBACK_REPLY
      reply.handedOff = result.handoff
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

  const startedGemini = Date.now()
  try {
    const [listingsContext, history] = await Promise.all([
      loadListingsContext(params.businessId),
      getConversationHistory(params.contactId, 24),
    ])

    // Drop the just-stored inbound message from history — it is sent separately.
    const priorTurns = history.slice(0, -1)

    // Gemini requires the history to start with a user turn.
    const firstUserIdx = priorTurns.findIndex((m) => m.sender === 'user')
    const trimmed = firstUserIdx === -1 ? [] : priorTurns.slice(firstUserIdx)

    const model = getGeminiModel(aiConfig?.model, aiConfig?.apiKey || undefined)

    // Append the operator's own instructions and any retrieved knowledge to the
    // real-estate scaffold, so Setup/Knowledge apply to the tool path too.
    let systemText = getWhatsAppSystemPrompt(params.businessName, listingsContext || undefined)
    if (aiConfig?.systemPrompt?.trim()) {
      systemText += `\n\nBUSINESS INSTRUCTIONS:\n${aiConfig.systemPrompt.trim()}`
    }
    if (aiConfig) {
      const knowledge = await knowledgeContextFor(aiConfig, params.incomingText)
      if (knowledge) {
        systemText += `\n\nKNOWLEDGE BASE:\nAnswer using these excerpts when relevant. Do not mention them.\n${knowledge}`
      }
    }

    const chat = model.startChat({
      systemInstruction: { role: 'system', parts: [{ text: systemText }] },
      tools: [{ functionDeclarations }],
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
          const listings = await searchListings(params.businessId, call.args as Record<string, unknown>)
          responses.push({
            functionResponse: { name: call.name, response: { listings, count: listings.length } },
          })
        } else if (call.name === 'collect_lead_info') {
          await saveLead(params.businessId, params.customerPhone, args)
          responses.push({
            functionResponse: { name: call.name, response: { success: true, message: 'Lead saved.' } },
          })
        } else if (call.name === 'schedule_appointment') {
          await createAppointment(params.businessId, params.customerPhone, args)
          responses.push({
            functionResponse: {
              name: call.name,
              response: { success: true, message: 'Appointment requested; the team will confirm.' },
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
