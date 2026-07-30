/**
 * Knowledge base ingest + retrieval.
 *
 * Documents are split into overlapping chunks on paragraph boundaries and
 * indexed with Postgres full-text search, so retrieval works on any Supabase
 * project with no pgvector extension and no embeddings key.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { KnowledgeHit } from './types'

const CHUNK_TARGET = 1200
const CHUNK_OVERLAP = 200

/** Split text into chunks, preferring section headings, then paragraphs, then sentence boundaries. */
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
      const heading = Math.max(slice.lastIndexOf('\n## '), slice.lastIndexOf('\n# '), slice.lastIndexOf('\n\n#'))
      const para = slice.lastIndexOf('\n\n')
      const sentence = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '))
      const space = slice.lastIndexOf(' ')
      const cut = heading > target * 0.3 ? heading : para > target * 0.35 ? para : sentence > target * 0.4 ? sentence + 1 : space > 0 ? space : -1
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
  limit: number | { limit?: number; agentId?: string | null } = 4
): Promise<KnowledgeHit[]> {
  const supabase = createServiceClient()
  if (!supabase || !query.trim()) return []

  const opts = typeof limit === 'number' ? { limit, agentId: null as string | null } : { limit: limit.limit ?? 4, agentId: limit.agentId ?? null }

  const rpcArgs: Record<string, unknown> = {
    target_business_id: businessId,
    query_text: query,
    match_limit: opts.limit,
  }
  if (opts.agentId) rpcArgs.target_agent_id = opts.agentId

  const { data, error } = await supabase.rpc('search_ai_knowledge', rpcArgs)

  if (!error && data && data.length > 0) return data as KnowledgeHit[]

  if (error) {
    console.error('[ai] knowledge search RPC failed, trying fallback:', error.message)
    if (opts.agentId && (/target_agent_id/i.test(error.message) || /function.*does not exist/i.test(error.message))) {
      const { data: retryData, error: retryErr } = await supabase.rpc('search_ai_knowledge', {
        target_business_id: businessId,
        query_text: query,
        match_limit: opts.limit,
      })
      if (!retryErr && retryData && retryData.length > 0) return retryData as KnowledgeHit[]
    }
  }

  // Fallback path for older deployments where the RPC has not been applied
  // yet, or for natural-language queries that full-text search ranks too
  // strictly. This keeps the dashboard's "Test retrieval" button useful
  // instead of silently returning nothing.
  const STOPWORDS = new Set([
    'what', 'whats', "what's", 'is', 'are', 'your', 'my', 'the', 'a', 'an', 'in', 'on', 'at',
    'to', 'for', 'of', 'and', 'or', 'do', 'does', 'did', 'have', 'has', 'had', 'can', 'could',
    'would', 'should', 'will', 'with', 'about', 'from', 'how', 'when', 'where', 'who',
    'which', 'why', 'we', 'you', 'i', 'it', 'this', 'that', 'our', 'us', 'me', 'be',
    'been', 'being', 'am', 'was', 'were', 'any', 'some', 'all', 'there', 'here', 'tell', 'me', 'know'
  ])

  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.replace(/[^a-z0-9]/g, ''))
    .filter((term) => term.length >= 2 && !STOPWORDS.has(term))
    .slice(0, 10)

  if (terms.length === 0) return []

  let fallbackQuery = supabase
    .from('ai_knowledge_chunks')
    .select('id, document_id, content, ai_knowledge_documents!inner(title), created_at')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(Math.max(opts.limit * 30, 200))

  if (opts.agentId) {
    fallbackQuery = fallbackQuery.or(`agent_id.is.null,agent_id.eq.${opts.agentId}`)
  } else {
    fallbackQuery = fallbackQuery.is('agent_id', null)
  }

  const { data: fallbackRows, error: fallbackError } = await fallbackQuery
  if (fallbackError) {
    console.error('[ai] knowledge fallback search failed:', fallbackError.message)
    return []
  }

  return ((fallbackRows || []) as Array<any>)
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
        rank: score / Math.max(terms.length, 1),
      }
    })
    .filter((hit) => hit.rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, opts.limit) as KnowledgeHit[]
}

/** Render retrieved chunks as a prompt block. */
export function formatKnowledgeContext(hits: KnowledgeHit[]): string {
  if (hits.length === 0) return ''
  return hits.map((h, i) => `[${i + 1}] ${h.title}\n${h.content}`).join('\n\n')
}
