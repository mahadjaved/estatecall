/**
 * Resolve which AI agent persona should answer a given turn.
 *
 * Priority:
 *   1. A listing-specific agent, if the user's message clearly refers to a
 *      listing that has an `agent_id` assigned (and that agent is active).
 *   2. The channel default agent (website, WhatsApp, or AI config default).
 *   3. The AI config's system prompt (legacy behaviour) — no named agent.
 *
 * Also returns the concatenated knowledge (business-wide + agent-specific) and
 * the resolved listing context so the system prompt can be grounded.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import {
  buildKnowledgeRetrievalQuery,
  formatKnowledgeContext,
  isInventoryKnowledgeQuery,
  searchKnowledge,
} from './knowledge'
import { loadAiConfig } from './config'

export interface ResolvedAgent {
  /** null means "use the legacy ai_configs.system_prompt with no named agent". */
  agentId: string | null
  agentName: string | null
  /** Combined instructions: agent system_prompt (if any) + business instructions. */
  systemPrompt: string | null
  /** Knowledge excerpts scoped to the business + agent. */
  knowledge: string
  /** Formatted listings block (already human-readable). */
  listings: string
  /** If the user's message matched a specific listing, return its summary. */
  activeListing: ResolvedListing | null
  /** false when the custom website is disabled — tells callers to skip listing queries. */
  websiteEnabled: boolean
}

export interface ResolvedListing {
  id: string
  title: string
  agent_id: string | null
  summary: string
}

interface FormatOptions {
  limit?: number
  /** If present, force this listing to be at the top of the listing context. */
  prioritizeListingId?: string | null
}

function formatListing(l: Record<string, unknown>, index: number): string {
  const location = [l.street_address, l.city, l.state].filter(Boolean).join(', ') as string
  const price = l.price ? `$${Number(l.price).toLocaleString()}` : 'On request'
  const beds = l.bedrooms ?? 'N/A'
  const baths = l.bathrooms ?? 'N/A'
  const area = l.area_sqft ? `${Number(l.area_sqft).toLocaleString()} sqft` : 'N/A'
  const features = Array.isArray(l.features) && l.features.length ? (l.features as string[]).join(', ') : ''
  const desc = l.description ? `\nAbout: ${l.description}` : ''
  return [
    `${index + 1}. ${l.title}${l.id ? ` [id:${l.id}]` : ''}`,
    `Type: ${l.property_type} | For: ${l.listing_type === 'for_sale' ? 'Sale' : 'Rent'} | Status: ${l.status}`,
    location ? `Location: ${location}` : null,
    `Price: ${price}`,
    `Bedrooms: ${beds} | Bathrooms: ${baths} | Area: ${area}`,
    features ? `Features: ${features}` : null,
    desc,
  ]
    .filter(Boolean)
    .join('\n')
}

async function loadListings(businessId: string, opts: FormatOptions = {}): Promise<{ all: string[]; rows: Record<string, unknown>[] }> {
  const supabase = createServiceClient()
  if (!supabase) return { all: [], rows: [] }
  const limit = opts.limit ?? 20

  const { data } = await supabase
    .from('listings')
    .select('id, title, description, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features, agent_id, is_featured')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .eq('is_visible_to_ai', true)
    .order('is_featured', { ascending: false })
    .limit(limit + 5)

  const rows = ((data || []) as Record<string, unknown>[]).slice(0, limit)
  if (opts.prioritizeListingId) {
    const idx = rows.findIndex((r) => r.id === opts.prioritizeListingId)
    if (idx > 0) {
      const [picked] = rows.splice(idx, 1)
      rows.unshift(picked)
    }
  }
  return { all: rows.map((r, i) => formatListing(r, i)), rows }
}

/**
 * Try to find a specific listing referenced in `text`. Returns the row if a
 * strong match exists, otherwise null. Matching is deliberately permissive:
 * full/partial title or address overlap, or a past "current listing" we know.
 */
async function detectListing(businessId: string, text: string, candidates: Record<string, unknown>[]): Promise<Record<string, unknown> | null> {
  if (!text || candidates.length === 0) return null
  const supabase = createServiceClient()
  if (!supabase) return null
  const term = text.replace(/[%_'"(),]/g, ' ').trim()
  if (!term) return null

  // Prefer an exact-ish title / address match in the active set first.
  const { data } = await supabase
    .from('listings')
    .select('id, title, description, property_type, listing_type, status, street_address, city, state, price, bedrooms, bathrooms, area_sqft, features, agent_id')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .eq('is_visible_to_ai', true)
    .or(
      `title.ilike.%${term}%,city.ilike.%${term}%,state.ilike.%${term}%,description.ilike.%${term}%,street_address.ilike.%${term}%`
    )
    .limit(3)

  const hits = (data || []) as Record<string, unknown>[]
  if (hits.length === 0) {
    // Fall back to checking the candidate list for a loose token match.
    const tokens = term.toLowerCase().split(/\s+/).filter((t) => t.length > 3)
    for (const row of candidates) {
      const hay = String(row.title || '').toLowerCase() + ' ' + String(row.street_address || '').toLowerCase() + ' ' + String(row.city || '').toLowerCase()
      if (tokens.some((t) => hay.includes(t))) return row
    }
    return null
  }
  // Pick the shortest-title match — it's usually the most specific.
  hits.sort((a, b) => String(a.title).length - String(b.title).length)
  return hits[0]
}

/** Lightweight listing reference detection reused by human chat routing. */
export async function resolveListingReference(
  businessId: string,
  incomingText: string
): Promise<{ id: string; title: string } | null> {
  const { rows } = await loadListings(businessId, { limit: 40 })
  const matched = await detectListing(businessId, incomingText, rows)
  if (!matched?.id) return null
  return { id: String(matched.id), title: String(matched.title || 'Listing') }
}

export interface ResolveOptions {
  businessId: string
  /** 'website' | 'whatsapp' | 'widget' | 'playground' */
  channel?: 'website' | 'whatsapp' | 'widget' | 'playground'
  /** Slug (website) or other channel identifier. Used to look up website default agent. */
  businessSlug?: string | null
  /** Optional default agent id already resolved by caller. */
  suggestedAgentId?: string | null
  /** Optional listing id the user is currently viewing (forces priority). */
  contextListingId?: string | null
  /** The user's latest message text. */
  incomingText: string
  /** A short tail of the recent conversation. Used only to resolve vague
   * follow-ups such as "what is the price of that one?". */
  conversationContext?: string | null
  /** How many listings to include in system prompt. */
  listingLimit?: number
}

export async function resolveAgentForTurn(opts: ResolveOptions): Promise<ResolvedAgent> {
  const supabase = createServiceClient()
  const { businessId, incomingText } = opts

  // ── Website-enabled check ───────────────────────────────────────────
  // When the custom website is disabled the platform is a standalone CRM.
  // The bot must NOT use dashboard listing data — on ANY channel (website
  // widget, embedded chat, WhatsApp, playground). It should answer from the
  // Knowledge Base (which includes Website Import data) instead. One shared
  // decision keeps every channel consistent.
  let websiteEnabled = true
  if (supabase) {
    const { data: site } = await supabase
      .from('websites')
      .select('is_published')
      .eq('business_id', businessId)
      .limit(1)
      .maybeSingle()
    websiteEnabled = (site as { is_published?: boolean } | null)?.is_published !== false
  }

  // ── Load dashboard listings (only when website is enabled) ─────────
  const { all: listingBlocks, rows } = websiteEnabled
    ? await loadListings(businessId, {
        limit: opts.listingLimit ?? 18,
        prioritizeListingId: opts.contextListingId ?? null,
      })
    : { all: [] as string[], rows: [] as Record<string, unknown>[] }

  // ── 1. Channel default agent id ────────────────────────────────────
  let channelDefaultId: string | null = opts.suggestedAgentId ?? null
  if (!channelDefaultId && supabase) {
    if (opts.suggestedAgentId) {
      channelDefaultId = opts.suggestedAgentId
    } else if (opts.channel === 'website' && opts.businessSlug && websiteEnabled) {
      // Only use the website's assigned agent when the website is live.
      const { data: site } = await supabase
        .from('websites')
        .select('agent_id')
        .eq('business_id', businessId)
        .limit(1)
        .maybeSingle()
      channelDefaultId = (site as { agent_id?: string | null } | null)?.agent_id ?? null
    } else if (opts.channel === 'whatsapp') {
      const { data: cfg } = await supabase
        .from('whatsapp_config')
        .select('ai_agent_id')
        .eq('business_id', businessId)
        .limit(1)
        .maybeSingle()
      channelDefaultId = (cfg as { ai_agent_id?: string | null } | null)?.ai_agent_id ?? null
    }
    if (!channelDefaultId) {
      const { data: aiCfg } = await supabase
        .from('ai_configs')
        .select('default_agent_id')
        .eq('business_id', businessId)
        .limit(1)
        .maybeSingle()
      channelDefaultId = (aiCfg as { default_agent_id?: string | null } | null)?.default_agent_id ?? null
    }
  }

  // ── 2. Listing-specific agent detection (only when website enabled) ─
  let activeListing: ResolvedListing | null = null
  let listingAgentId: string | null = null
  if (websiteEnabled) {
    const matched = await detectListing(businessId, incomingText, rows)
    if (matched) {
      listingAgentId = (matched.agent_id as string | null) || null
      activeListing = {
        id: matched.id as string,
        title: matched.title as string,
        agent_id: listingAgentId,
        summary: formatListing(matched, 0),
      }
    } else if (opts.contextListingId) {
      const forced = rows.find((r) => r.id === opts.contextListingId)
      if (forced) {
        listingAgentId = (forced.agent_id as string | null) || null
        activeListing = {
          id: forced.id as string,
          title: forced.title as string,
          agent_id: listingAgentId,
          summary: formatListing(forced, 0),
        }
      }
    }
  }

  const effectiveAgentId = listingAgentId || channelDefaultId

  let agentName: string | null = null
  let agentPrompt: string | null = null
  if (effectiveAgentId && supabase) {
    const { data: agentRow } = await supabase
      .from('agents')
      .select('id, name, system_prompt, is_active')
      .eq('id', effectiveAgentId)
      .eq('business_id', businessId)
      .limit(1)
      .maybeSingle()
    if (agentRow && (agentRow as { is_active?: boolean }).is_active !== false) {
      agentName = (agentRow as { name: string }).name
      agentPrompt = (agentRow as { system_prompt?: string | null }).system_prompt || null
    } else {
      agentName = null
    }
  }

  // ── 3. Knowledge base ──────────────────────────────────────────────
  // Exactly one inventory is authoritative at a time.
  //
  //  - Builder ON  → the listings table is the inventory. Knowledge is still
  //    searched for non-inventory questions (services, hours, policies), but
  //    documents scraped from the realtor's *external* site are excluded, or
  //    the bot would quote properties that are not in the listing database.
  //  - Builder OFF → there is no listing database to answer from, so the
  //    imported site becomes the source and is always searched, business-wide
  //    rather than agent-scoped so nothing is unreachable.
  const aiConfig = await loadAiConfig(businessId)
  let knowledge = ''
  const shouldSearchKnowledge = websiteEnabled
    ? aiConfig?.useKnowledgeBase
    : true // always search when website is disabled

  if (shouldSearchKnowledge) {
    const knowledgeAgentId = websiteEnabled ? effectiveAgentId : null
    const retrievalQuery = buildKnowledgeRetrievalQuery(incomingText, opts.conversationContext)
    const inventoryQuestion = isInventoryKnowledgeQuery(retrievalQuery)
    const hits = await searchKnowledge(businessId, retrievalQuery, {
      // External inventory often has one document per property. A slightly
      // wider window preserves a useful selection while balanceHits prevents
      // one long catalog page from consuming every slot.
      limit: websiteEnabled ? 6 : 10,
      agentId: knowledgeAgentId,
      excludeWebsiteImport: websiteEnabled,
      sourceType: !websiteEnabled && inventoryQuestion ? 'website_import' : undefined,
    })
    knowledge = formatKnowledgeContext(hits)
  }

  // ── 4. Build system prompt ─────────────────────────────────────────
  const parts: string[] = []
  if (agentPrompt?.trim()) {
    parts.push(`AGENT PERSONA (${agentName || 'Agent'}):\n${agentPrompt.trim()}`)
  }
  if (activeListing) {
    parts.push(
      `CURRENT LISTING FOCUS:\nThe customer is asking specifically about "${activeListing.title}". Quietly switch to the specialist agent for this listing. Use the details below as the primary source for this property:\n${activeListing.summary}`
    )
  }
  const combinedSystemPrompt = parts.length ? parts.join('\n\n') : null

  return {
    agentId: effectiveAgentId,
    agentName,
    systemPrompt: combinedSystemPrompt,
    knowledge,
    listings: listingBlocks.join('\n\n'),
    activeListing,
    websiteEnabled,
  }
}


