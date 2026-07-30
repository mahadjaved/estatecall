/**
 * Update or delete a single universal knowledge base document.
 * 
 * Only documents without agent_id (universal/business-wide) can be
 * managed from this endpoint. Bot-specific documents are managed
 * through the agents interface.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { reindexDocument } from '@/lib/ai/knowledge'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params

  let body: { title?: string; content?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Only update universal documents (those without agent_id)
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (body.title !== undefined) {
    const title = body.title.trim()
    if (!title) return NextResponse.json({ error: 'Title cannot be empty' }, { status: 400 })
    updates.title = title
  }
  if (body.content !== undefined) {
    const content = body.content.trim()
    if (!content) return NextResponse.json({ error: 'Content cannot be empty' }, { status: 400 })
    updates.content = content
  }

  const { data, error } = await supabase
    .from('ai_knowledge_documents')
    .update(updates)
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .is('agent_id', null)  // Only update universal documents
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Document not found or is bot-specific' }, { status: 404 })

  // Content changed → rebuild the chunks so retrieval stays accurate.
  let chunkCount: number | undefined
  if (body.content !== undefined) {
    chunkCount = await reindexDocument(id, auth.businessId, (data as { content: string }).content)
  }

  return NextResponse.json({ document: { ...data, ...(chunkCount !== undefined ? { chunk_count: chunkCount } : {}) } })
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Only delete universal documents (those without agent_id)
  const { error } = await supabase
    .from('ai_knowledge_documents')
    .delete()
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .is('agent_id', null)  // Only delete universal documents

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Check if document was actually deleted (or if it was bot-specific)
  const { data: check } = await supabase
    .from('ai_knowledge_documents')
    .select('id')
    .eq('id', id)
    .single()

  if (check) {
    return NextResponse.json({ error: 'Cannot delete bot-specific documents from here' }, { status: 403 })
  }

  return NextResponse.json({ success: true })
}
