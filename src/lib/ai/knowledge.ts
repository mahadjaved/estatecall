/**
 * Knowledge base ingest + retrieval.
 *
 * Documents are split into overlapping chunks on paragraph boundaries and
 * indexed with Postgres full-text search, so retrieval works on any Supabase
 * project with no pgvector extension and no embeddings key.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { KnowledgeHit } from './types'

const CHUNK_TARGET = 900
const CHUNK_OVERLAP = 120

/** Split text into chunks, preferring paragraph then sentence boundaries. */
export function chunkText(input: string, target = CHUNK_TARGET, overlap = CHUNK_OVERLAP): string[] {
  const text = (input || '').replace(/\r\n/g, '\n').trim()
  if (!text) return []
  if (text.length <= target) return [text]

  const chunks: string[] = []
  let cursor = 0

  while (cursor < text.length) {
    let end = Math.min(cursor + target, text.length)

    if (end < text.length) {
      const slice = text.slice(cursor, end)
      const para = slice.lastIndexOf('\n\n')
      const sentence = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '))
      const space = slice.lastIndexOf(' ')
      const cut = para > target * 0.4 ? para : sentence > target * 0.4 ? sentence + 1 : space > 0 ? space : -1
      if (cut > 0) end = cursor + cut
    }

    const piece = text.slice(cursor, end).trim()
    if (piece) chunks.push(piece)

    if (end >= text.length) break
    cursor = Math.max(end - overlap, cursor + 1)
  }

  return chunks
}

/** Replace a document's chunks (called on create and on edit). */
export async function reindexDocument(documentId: string, businessId: string, content: string): Promise<number> {
  const supabase = createServiceClient()
  if (!supabase) return 0

  await supabase.from('ai_knowledge_chunks').delete().eq('document_id', documentId)

  const chunks = chunkText(content)
  if (chunks.length === 0) return 0

  const { data: document } = await supabase
    .from('ai_knowledge_documents')
    .select('agent_id')
    .eq('id', documentId)
    .eq('business_id', businessId)
    .maybeSingle()
  const agentId = (document as { agent_id?: string | null } | null)?.agent_id ?? null

  const rows = chunks.map((chunk, index) => ({
    document_id: documentId,
    business_id: businessId,
    agent_id: agentId,
    chunk_index: index,
    content: chunk,
  }))

  let { error } = await supabase.from('ai_knowledge_chunks').insert(rows)

  // Older deployments may not have the agent-scoping migration yet. Keep
  // indexing functional and let that migration backfill agent_id when applied.
  if (error && /agent_id/i.test(error.message)) {
    const retry = await supabase.from('ai_knowledge_chunks').insert(
      rows.map(({ agent_id: _agentId, ...row }) => row)
    )
    error = retry.error
  }

  if (error) {
    console.error('[ai] failed to index knowledge chunks:', error.message)
    return 0
  }
  return chunks.length
}

export interface SearchKnowledgeOptions {
  limit?: number
  agentId?: string | null
  /** Exclude the inventory scraped from an external website. */
  excludeWebsiteImport?: boolean
  /** Restrict retrieval to one source. Used when the external site is the
   * authoritative inventory, so a similarly-worded FAQ cannot crowd a listing
   * out of the small context window. */
  sourceType?: 'manual' | 'website_import'
}

const INVENTORY_LANGUAGE =
  /\b(property|properties|listing|listings|house|houses|home|homes|apartment|apartments|condo|condos|townhouse|villa|land|commercial|rent|rental|sale|buy|purchase|price|cost|bed|beds|bedroom|bedrooms|bath|bathroom|sq\.?\s*ft|square\s+feet|available|availability|mls)\b/i

const CONTEXT_DEPENDENT_QUESTION =
  /\b(it|its|that|this|one|ones|first|second|third|last|former|latter|there|they|them|those|these|price|cost|details?|more|bedrooms?|bathrooms?|size|area|address|location|available|availability|how much|tell me more|what about)\b/i

/** Whether a turn is asking about real-estate inventory rather than policy or
 * general business knowledge. Exported so every channel applies the same
 * source boundary. */
export function isInventoryKnowledgeQuery(text: string): boolean {
  return INVENTORY_LANGUAGE.test(text || '')
}

/**
 * Retrieval used to search only the latest message. Follow-ups such as "what
 * is its price?" therefore lost the listing name from the previous turn and
 * matched an arbitrary price chunk. Carry a small amount of recent context
 * only for short/anaphoric turns; specific standalone questions stay clean.
 */
export function buildKnowledgeRetrievalQuery(current: string, conversationContext?: string | null): string {
  const question = (current || '').trim()
  const context = (conversationContext || '').trim()
  if (!question || !context) return question

  const wordCount = question.split(/\s+/u).filter(Boolean).length
  if (wordCount > 14 || !CONTEXT_DEPENDENT_QUESTION.test(question)) return question

  // The tail contains the immediately preceding listing selection. A cap also
  // prevents a long chat transcript from diluting full-text ranking.
  const contextTail = context.slice(-1_800)
  return `${question}\n${contextTail}`
}

const MONEY_CLAIM_PATTERN =
  /(?:[$£€₨]\s*\d[\d,.]*(?:\s*(?:k|m|million|billion))?|\b(?:USD|GBP|EUR|AED|PKR|CAD|AUD|INR)\s*\d[\d,.]*(?:\s*(?:k|m|million|billion))?|\b\d[\d,.]*(?:\s*(?:k|m|million|billion))?\s*(?:USD|GBP|EUR|AED|PKR|CAD|AUD|INR)\b)/gi

function moneyAmountSignature(value: string): string {
  const amount = value.match(/\d[\d,.]*/)?.[0] || ''
  return amount.replace(/\D/g, '')
}

/**
 * Last-line defence against a model inventing a price in external inventory
 * mode. Formatting may change, so compare normalized digits; a price that does
 * not occur anywhere in the retrieved source is not allowed through.
 */
export function hasUngroundedMoneyClaim(response: string, knowledgeContext: string): boolean {
  const claims = response.match(MONEY_CLAIM_PATTERN) || []
  if (claims.length === 0) return false
  const explicitPriceValues = Array.from(
    knowledgeContext.matchAll(/\b(?:price|low price|high price|asking price)\s*:?\s*(?:[A-Z]{3}\s*)?([$£€₨]?\s*\d[\d,.]*)/gi),
    (match) => match[1]
  )
  const sourceAmounts = new Set(
    [...(knowledgeContext.match(MONEY_CLAIM_PATTERN) || []), ...explicitPriceValues]
      .map(moneyAmountSignature)
      .filter(Boolean)
  )
  return claims.some((claim) => {
    const amount = moneyAmountSignature(claim)
    return Boolean(amount) && !sourceAmounts.has(amount)
  })
}

interface DocumentSourceRow {
  id: string
  source_type?: string | null
}

/**
 * Keep enough context from one matching document to answer a detail question,
 * while preventing a long page from occupying every result slot.
 */
function balanceHits(hits: KnowledgeHit[], limit: number): KnowledgeHit[] {
  const selected: KnowledgeHit[] = []
  const perDocument = new Map<string, number>()
  const seen = new Set<string>()

  for (const hit of hits) {
    if (selected.length >= limit) break
    if (seen.has(hit.id)) continue
    const count = perDocument.get(hit.document_id) || 0
    if (count >= 2) continue
    seen.add(hit.id)
    perDocument.set(hit.document_id, count + 1)
    selected.push(hit)
  }

  // A very small result set may only have chunks from one document. Do not
  // discard useful matches just to enforce diversity.
  if (selected.length < limit) {
    for (const hit of hits) {
      if (selected.length >= limit) break
      if (seen.has(hit.id)) continue
      seen.add(hit.id)
      selected.push(hit)
    }
  }

  return selected
}

async function filterRpcHitsBySource(
  hits: KnowledgeHit[],
  opts: Required<Pick<SearchKnowledgeOptions, 'excludeWebsiteImport'>> & Pick<SearchKnowledgeOptions, 'sourceType'>
): Promise<KnowledgeHit[]> {
  if (!opts.excludeWebsiteImport && !opts.sourceType) return hits

  const supabase = createServiceClient()
  if (!supabase || hits.length === 0) return []
  const documentIds = [...new Set(hits.map((hit) => hit.document_id))]
  const { data, error } = await supabase
    .from('ai_knowledge_documents')
    .select('id, source_type')
    .in('id', documentIds)

  // A required source boundary is a correctness boundary. If it cannot be
  // verified, use the direct-table fallback rather than leaking the wrong
  // inventory into the prompt.
  if (error) {
    console.error('[ai] could not verify knowledge sources:', error.message)
    return []
  }

  const sourceByDocument = new Map(
    ((data || []) as DocumentSourceRow[]).map((row) => [row.id, row.source_type || 'manual'])
  )

  return hits
    .filter((hit) => {
      const sourceType = sourceByDocument.get(hit.document_id) || 'manual'
      if (opts.sourceType && sourceType !== opts.sourceType) return false
      if (opts.excludeWebsiteImport && sourceType === 'website_import') return false
      return true
    })
    .map((hit) => ({ ...hit, sourceType: sourceByDocument.get(hit.document_id) || 'manual' }))
}

/** Retrieve the most relevant chunks for a question. Never throws.
 *
 * When `agentId` is provided, results include both business-wide chunks
 * (agent_id IS NULL) and chunks scoped to that specific agent.
 */
export async function searchKnowledge(
  businessId: string,
  query: string,
  limit: number | SearchKnowledgeOptions = 4
): Promise<KnowledgeHit[]> {
  const supabase = createServiceClient()
  if (!supabase || !query.trim()) return []

  const opts =
    typeof limit === 'number'
      ? {
          limit,
          agentId: null as string | null,
          excludeWebsiteImport: false,
          sourceType: undefined as SearchKnowledgeOptions['sourceType'],
        }
      : {
          limit: limit.limit ?? 4,
          agentId: limit.agentId ?? null,
          excludeWebsiteImport: limit.excludeWebsiteImport ?? false,
          sourceType: limit.sourceType,
        }

  // Source filtering happens after the legacy RPC because deployed versions of
  // search_ai_knowledge have no source argument. Ask it for a wider candidate
  // set so manual documents cannot consume all slots before filtering.
  const candidateLimit = Math.max(opts.limit * (opts.sourceType || opts.excludeWebsiteImport ? 12 : 4), 24)
  const rpcArgs: Record<string, unknown> = {
    target_business_id: businessId,
    query_text: query,
    match_limit: candidateLimit,
  }
  if (opts.agentId) rpcArgs.target_agent_id = opts.agentId

  const { data, error } = await supabase.rpc('search_ai_knowledge', rpcArgs)

  if (!error && data && data.length > 0) {
    const candidates = await filterRpcHitsBySource(data as KnowledgeHit[], opts)
    if (candidates.length > 0) return balanceHits(candidates, opts.limit)
  }

  if (error) {
    console.error('[ai] knowledge search RPC failed, trying fallback:', error.message)
  }

  // Fallback path for older deployments where the RPC has not been applied,
  // and for source-filtered searches whose RPC candidate set was exhausted.
  // Filter in PostgREST before limiting; the old implementation selected an
  // arbitrary first 50 chunks and made later imported listings unreachable.
  const terms = query
    .toLocaleLowerCase()
    .split(/\s+/u)
    .map((term) => term.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((term) => term.length >= 2)
    .slice(0, 12)

  if (terms.length === 0) return []

  let fallbackQuery = supabase
    .from('ai_knowledge_chunks')
    .select('id, document_id, content, ai_knowledge_documents!inner(title, source_type)')
    .eq('business_id', businessId)
    .or(terms.map((term) => `content.ilike.%${term}%`).join(','))
    .limit(Math.max(opts.limit * 100, 500))

  if (opts.agentId) fallbackQuery = fallbackQuery.or(`agent_id.is.null,agent_id.eq.${opts.agentId}`)
  if (opts.sourceType) {
    fallbackQuery = fallbackQuery.eq('ai_knowledge_documents.source_type', opts.sourceType)
  } else if (opts.excludeWebsiteImport) {
    fallbackQuery = fallbackQuery.neq('ai_knowledge_documents.source_type', 'website_import')
  }

  const { data: fallbackRows, error: fallbackError } = await fallbackQuery
  if (fallbackError) {
    console.error('[ai] knowledge fallback search failed:', fallbackError.message)
    return []
  }

  const normalizedTerms = [...new Set(terms)]
  const phrase = normalizedTerms.join(' ')
  const ranked = ((fallbackRows || []) as Array<Record<string, unknown>>)
    .map((row) => {
      const content = String(row.content || '')
      const normalizedContent = content
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
      const embedded = row.ai_knowledge_documents
      const doc = Array.isArray(embedded) ? embedded[0] : embedded
      const document = (doc || {}) as { title?: string; source_type?: string }
      const normalizedTitle = String(document.title || '').toLocaleLowerCase()
      const matchedTerms = normalizedTerms.filter((term) => normalizedContent.includes(term))
      const titleMatches = normalizedTerms.filter((term) => normalizedTitle.includes(term)).length
      const phraseBonus = phrase.length > 2 && normalizedContent.includes(phrase) ? 2 : 0
      const score = (matchedTerms.length + titleMatches * 1.5 + phraseBonus) / Math.max(normalizedTerms.length, 1)

      return {
        id: String(row.id),
        document_id: String(row.document_id),
        content,
        title: document.title || 'Knowledge document',
        sourceType: document.source_type || 'manual',
        rank: score,
      } satisfies KnowledgeHit
    })
    .filter((hit) => hit.rank > 0)
    .sort((a, b) => b.rank - a.rank)

  return balanceHits(ranked, opts.limit)
}

/** Render retrieved chunks as a prompt block. */
export function formatKnowledgeContext(hits: KnowledgeHit[]): string {
  if (hits.length === 0) return ''
  return hits.map((h, i) => `[${i + 1}] ${h.title}\n${h.content}`).join('\n\n')
}
