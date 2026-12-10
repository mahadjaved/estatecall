import { NextRequest, NextResponse } from 'next/server'
import { isDenied, requirePermission } from '@/lib/business/require-role'
import { resolveAgentForTurn } from '@/lib/ai/agent-resolver'
import { loadAiConfig } from '@/lib/ai/config'
import { buildSystemPrompt, generateReply, logAiUsage } from '@/lib/ai/generate'
import { knowledgeQueryForTurn } from '@/lib/ai/query'
import type { ChatMessage } from '@/lib/ai/types'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const maxDuration = 60

export async function POST(request: NextRequest) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response
  const input = await request.json().catch(() => null)
  if (!input || typeof input.contactId !== 'string') {
    return NextResponse.json({ error: 'A contact is required' }, { status: 400 })
  }
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data: contact } = await db.from('contacts')
    .select('id, assigned_to').eq('business_id', auth.businessId).eq('id', input.contactId).maybeSingle()
  if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Conversation unavailable' }, { status: 404 })
  }
  const { data, error } = await db.from('messages')
    .select('sender, content').eq('business_id', auth.businessId).eq('contact_id', contact.id)
    .neq('message_type', 'reaction')
    .order('timestamp', { ascending: false }).order('id', { ascending: false }).limit(20)
  if (error) return NextResponse.json({ error: 'Could not read message history' }, { status: 502 })
  const messages: ChatMessage[] = (data || []).reverse()
    .filter((message) => message.content.trim())
    .map((message) => ({ role: message.sender === 'user' ? 'user' : 'assistant', content: message.content.slice(0, 4096) }))
  const index = messages.findLastIndex((item) => item.role === 'user')
  if (index < 0) return NextResponse.json({ error: 'This chat has no customer message to answer.' }, { status: 422 })
  const config = await loadAiConfig(auth.businessId)
  if (!config?.apiKey) return NextResponse.json({ error: 'Configure an AI provider in Settings.' }, { status: 503 })
  const incomingText = messages[index].content
  const started = Date.now()
  const usage = { businessId: auth.businessId, contactId: contact.id, provider: config.provider, model: config.model, mode: 'draft' as const }
  try {
    const agent = await resolveAgentForTurn({
      businessId: auth.businessId, channel: 'whatsapp', useKnowledgeBase: config.useKnowledgeBase,
      incomingText, knowledgeQuery: knowledgeQueryForTurn(incomingText, messages.slice(0, index)),
    })
    const systemPrompt = buildSystemPrompt({
      businessName: auth.businessName, systemPrompt: agent.systemPrompt || config.systemPrompt,
      knowledge: agent.knowledge, listings: agent.listings, autoReply: false,
    }) + '\nWrite only the suggested customer-facing reply in the customer’s language. Propose next steps instead of claiming any booking, send, or update was performed.'
    const result = await generateReply({ config, systemPrompt, messages: messages.slice(0, index + 1) })
    await logAiUsage({ ...usage, usage: result.usage, latencyMs: Date.now() - started, success: Boolean(result.text) })
    if (!result.text) return NextResponse.json({ error: 'The AI provider returned an empty draft.' }, { status: 502 })
    return NextResponse.json({ draft: result.text })
  } catch {
    await logAiUsage({ ...usage, usage: null, latencyMs: Date.now() - started, success: false })
    return NextResponse.json({ error: 'Could not generate a reply draft.' }, { status: 502 })
  }
}
