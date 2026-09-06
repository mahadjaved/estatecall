/**
 * POST /api/ai/playground
 *
 * Runs a prompt against the business's live AI setup without touching a real
 * WhatsApp conversation. Optional overrides let the operator try a different
 * model, temperature or system prompt before saving it.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { loadAiConfig } from '@/lib/ai/config'
import { buildSystemPrompt, generateReply, knowledgeContextFor, logAiUsage } from '@/lib/ai/generate'
import { searchKnowledge } from '@/lib/ai/knowledge'
import { AiError, type ChatMessage } from '@/lib/ai/types'
import { knowledgeQueryForTurn } from '@/lib/ai/query'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

interface Body {
  messages?: ChatMessage[]
  message?: string
  model?: string
  temperature?: number
  system_prompt?: string
  use_knowledge_base?: boolean
  auto_reply_mode?: boolean
}

export async function POST(request: NextRequest) {
  const auth = await requirePermission('ai_agent', 'full')
  if (isDenied(auth)) return auth.response

  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const history = Array.isArray(body.messages) ? body.messages : []
  const turns: ChatMessage[] = history
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim() }))
    .slice(-20)

  if (body.message?.trim()) turns.push({ role: 'user', content: body.message.trim() })
  if (turns.length === 0) return NextResponse.json({ error: 'A message is required' }, { status: 400 })

  const config = await loadAiConfig(auth.businessId)
  if (!config) return NextResponse.json({ error: 'AI is not configured' }, { status: 503 })

  // Apply per-run overrides without persisting them.
  if (body.model?.trim()) config.model = body.model.trim()
  if (typeof body.temperature === 'number' && body.temperature >= 0 && body.temperature <= 2) {
    config.temperature = body.temperature
  }
  if (body.system_prompt !== undefined) config.systemPrompt = body.system_prompt
  if (body.use_knowledge_base !== undefined) config.useKnowledgeBase = Boolean(body.use_knowledge_base)

  const lastUser = [...turns].reverse().find((t) => t.role === 'user')?.content || ''
  const lastUserIndex = turns.findLastIndex((turn) => turn.role === 'user')
  const knowledgeQuery = knowledgeQueryForTurn(lastUser, turns.slice(0, lastUserIndex))
  const knowledge = await knowledgeContextFor(config, knowledgeQuery)
  const hits = config.useKnowledgeBase ? await searchKnowledge(auth.businessId, knowledgeQuery) : []

  const systemPrompt = buildSystemPrompt({
    businessName: auth.businessName,
    systemPrompt: config.systemPrompt,
    knowledge,
    autoReply: Boolean(body.auto_reply_mode),
  })

  const started = Date.now()
  try {
    const result = await generateReply({ config, systemPrompt, messages: turns })
    const latency = Date.now() - started

    await logAiUsage({
      businessId: auth.businessId,
      mode: 'playground',
      provider: config.provider,
      model: config.model,
      usage: result.usage,
      latencyMs: latency,
      success: true,
    })

    return NextResponse.json({
      reply: result.text,
      handoff: result.handoff,
      usage: result.usage,
      latency_ms: latency,
      model: config.model,
      provider: config.provider,
      sources: hits.map((h) => ({ id: h.id, title: h.title, rank: h.rank })),
      system_prompt: systemPrompt,
    })
  } catch (err) {
    const latency = Date.now() - started
    const aiErr = err instanceof AiError ? err : null

    await logAiUsage({
      businessId: auth.businessId,
      mode: 'playground',
      provider: config.provider,
      model: config.model,
      usage: null,
      latencyMs: latency,
      success: false,
      errorMessage: err instanceof Error ? err.message : 'Unknown error',
    })

    return NextResponse.json(
      { error: aiErr?.message || 'AI request failed', code: aiErr?.code || 'provider_error' },
      { status: aiErr?.status || 500 }
    )
  }
}
