/**
 * Knowledge base documents (Universal/Business-wide).
 *
 * GET  /api/ai/knowledge          → list universal documents with chunk counts
 * POST /api/ai/knowledge          → create a universal document (and index it)
 * POST /api/ai/knowledge?probe=1  → preview what retrieval returns for a query
 *
 * Note: Bot-specific knowledge is managed through the agents API.
 * Only documents without agent_id are returned here (universal knowledge).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { reindexDocument, searchKnowledge } from '@/lib/ai/knowledge'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePermission('ai_agent', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Only return universal/business-wide documents (those without agent_id)
  const { data: docs, error } = await supabase
    .from('ai_knowledge_documents')
    .select('*')
    .eq('business_id', auth.businessId)
    .is('agent_id', null)
    .order('updated_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const { data: chunks } = await supabase
    .from('ai_knowledge_chunks')
    .select('document_id')
    .eq('business_id', auth.businessId)

  const counts = new Map<string, number>()
  for (const c of (chunks || []) as Array<{ document_id: string }>) {
    counts.set(c.document_id, (counts.get(c.document_id) || 0) + 1)
  }

  return NextResponse.json({
    documents: ((docs || []) as Array<{ id: string }>).map((d) => ({
      ...d,
      chunk_count: counts.get(d.id) || 0,
    })),
  })
}

export async function POST(request: NextRequest) {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  let body: { title?: string; content?: string; query?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  // Retrieval preview — lets the operator see what the AI would find.
  if (request.nextUrl.searchParams.get('probe')) {
    // For probe, search both universal and agent-specific knowledge
    const hits = await searchKnowledge(auth.businessId, body.query || '', { limit: 8, agentId: null })
    return NextResponse.json({ hits })
  }

  const title = (body.title || '').trim()
  const content = (body.content || '').trim()
  if (!title) return NextResponse.json({ error: 'Title is required' }, { status: 400 })
  if (!content) return NextResponse.json({ error: 'Content is required' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Create universal document (no agent_id)
  const { data, error } = await supabase
    .from('ai_knowledge_documents')
    .insert({ business_id: auth.businessId, created_by: auth.userId, title, content })
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const chunkCount = await reindexDocument((data as { id: string }).id, auth.businessId, content)

  return NextResponse.json({ document: { ...data, chunk_count: chunkCount } }, { status: 201 })
}
