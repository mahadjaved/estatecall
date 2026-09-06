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

/** Retrieve the most relevant chunks for a question. Never throws.
 *
 * When `agentId` is provided, results include both business-wide chunks
 * (agent_id IS NULL) and chunks scoped to that specific agent.
 */
export async function searchKnowledge(
  businessId: string,
  query: string,
  limit:
    | number
    | { limit?: number; agentId?: string | null; excludeWebsiteImport?: boolean; expandAdjacent?: boolean } = 4
): Promise<KnowledgeHit[]> {
  const supabase = createServiceClient()
  if (!supabase || !query.trim()) return []

  const opts =
    typeof limit === 'number'
      ? { limit, agentId: null as string | null, excludeWebsiteImport: false, expandAdjacent: false }
      : {
          limit: limit.limit ?? 4,
          agentId: limit.agentId ?? null,
          excludeWebsiteImport: limit.excludeWebsiteImport ?? false,
          expandAdjacent: limit.expandAdjacent ?? false,
        }

  const rpcArgs: Record<string, unknown> = {
    target_business_id: businessId,
    query_text: query,
    match_limit: opts.limit,
  }
  if (opts.agentId) rpcArgs.target_agent_id = opts.agentId

  const { data, error } = await supabase.rpc('search_ai_knowledge', rpcArgs)

  if (!error && data && data.length > 0) {
    const hits = data as KnowledgeHit[]
    // The RPC has no source filter, so imported-website chunks are dropped
    // here. See the `excludeWebsiteImport` note on the caller: the scraped
    // site and the listing database are alternative inventories, never both.
    if (!opts.excludeWebsiteImport) return opts.expandAdjacent ? expandAdjacentChunks(supabase, businessId, hits) : hits
    const ids = [...new Set(hits.map((h) => h.document_id))]
    if (ids.length === 0) return hits
    const { data: docs } = await supabase
      .from('ai_knowledge_documents')
      .select('id, source_type')
      .in('id', ids)
    const imported = new Set(
      ((docs || []) as Array<{ id: string; source_type?: string }>)
        .filter((d) => d.source_type === 'website_import')
        .map((d) => d.id)
    )
    const kept = hits.filter((h) => !imported.has(h.document_id))
    if (kept.length > 0) return opts.expandAdjacent ? expandAdjacentChunks(supabase, businessId, kept) : kept
    // Everything matched was imported — fall through to the manual-only
    // fallback below rather than returning imported content.
  }

  if (error) {
    console.error('[ai] knowledge search RPC failed, trying fallback:', error.message)
  }

  // Fallback path for older deployments where the RPC has not been applied
  // yet, or for natural-language queries that full-text search ranks too
  // strictly. This keeps the dashboard's "Test retrieval" button useful
  // instead of silently returning nothing.
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.replace(/[^a-z0-9]/g, ''))
    .filter((term) => term.length >= 3)
    .slice(0, 8)

  if (terms.length === 0) return []

  let fallbackQuery = supabase
    .from('ai_knowledge_chunks')
    .select('id, document_id, content, ai_knowledge_documents!inner(title, source_type)')
    .eq('business_id', businessId)
    .limit(Math.max(opts.limit * 20, 50))

  if (opts.agentId) fallbackQuery = fallbackQuery.or(`agent_id.is.null,agent_id.eq.${opts.agentId}`)

  const { data: fallbackRows, error: fallbackError } = await fallbackQuery
  if (fallbackError) {
    console.error('[ai] knowledge fallback search failed:', fallbackError.message)
    return []
  }

  const fallbackHits = ((fallbackRows || []) as Array<any>)
    .map((row) => {
      const content = String(row.content || '')
      const haystack = content.toLowerCase()
      const score = terms.reduce((acc, term) => acc + (haystack.includes(term) ? 1 : 0), 0)
      const doc = Array.isArray(row.ai_knowledge_documents) ? row.ai_knowledge_documents[0] : row.ai_knowledge_documents
      return {
        id: row.id,
        document_id: row.document_id,
        content,
        title: doc?.title || 'Knowledge document',
        sourceType: doc?.source_type as string | undefined,
        rank: score / Math.max(terms.length, 1),
      }
    })
    .filter((hit) => hit.rank > 0)
    .filter((hit) => !opts.excludeWebsiteImport || hit.sourceType !== 'website_import')
    .sort((a, b) => b.rank - a.rank)
    .slice(0, opts.limit) as KnowledgeHit[]

  return opts.expandAdjacent
    ? expandAdjacentChunks(supabase, businessId, fallbackHits)
    : fallbackHits
}

/** Include the chunks immediately before and after each match.
 *
 * Website pages are intentionally split into small chunks. A property title
 * can therefore match one chunk while its price, address or features live in
 * the next one. Expanding only around matched chunks preserves relevance while
 * giving the model the complete local passage.
 */
async function expandAdjacentChunks(
  supabase: NonNullable<ReturnType<typeof createServiceClient>>,
  businessId: string,
  hits: KnowledgeHit[]
): Promise<KnowledgeHit[]> {
  if (hits.length === 0) return hits

  const { data: matchedRows, error: matchedError } = await supabase
    .from('ai_knowledge_chunks')
    .select('id, document_id, chunk_index')
    .eq('business_id', businessId)
    .in('id', hits.map((hit) => hit.id))

  if (matchedError || !matchedRows?.length) return hits

  const locationByHit = new Map(
    (matchedRows as Array<{ id: string; document_id: string; chunk_index: number }>)
      .map((row) => [row.id, { documentId: row.document_id, index: Number(row.chunk_index) }] as const)
  )
  const windows = hits.flatMap((hit) => {
    const location = locationByHit.get(hit.id)
    return location ? [location] : []
  })

  const nearbyResults = await Promise.all(
    windows.map(({ documentId, index }) =>
      supabase
        .from('ai_knowledge_chunks')
        .select('id, document_id, chunk_index, content')
        .eq('business_id', businessId)
        .eq('document_id', documentId)
        .gte('chunk_index', Math.max(0, index - 1))
        .lte('chunk_index', index + 1)
        .order('chunk_index', { ascending: true })
    )
  )

  if (nearbyResults.some((result) => result.error)) return hits

  const hitById = new Map(hits.map((hit) => [hit.id, hit]))
  const titleByDocument = new Map(hits.map((hit) => [hit.document_id, hit.title]))
  const rankByDocument = new Map<string, number>()
  for (const hit of hits) {
    rankByDocument.set(hit.document_id, Math.max(rankByDocument.get(hit.document_id) || 0, hit.rank))
  }

  const expanded: KnowledgeHit[] = []
  const seen = new Set<string>()
  for (const result of nearbyResults) {
    for (const row of (result.data || []) as Array<{
      id: string
      document_id: string
      content: string
    }>) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      const directHit = hitById.get(row.id)
      expanded.push(directHit || {
        id: row.id,
        document_id: row.document_id,
        title: titleByDocument.get(row.document_id) || 'Knowledge document',
        content: row.content,
        rank: (rankByDocument.get(row.document_id) || 0) * 0.9,
      })
    }
  }

  return expanded.length > 0 ? expanded : hits
}

/** Render retrieved chunks as a prompt block. */
export function formatKnowledgeContext(hits: KnowledgeHit[]): string {
  if (hits.length === 0) return ''
  return hits.map((h, i) => `[${i + 1}] ${h.title}\n${h.content}`).join('\n\n')
}
