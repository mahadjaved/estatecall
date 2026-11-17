/**
 * POST /api/assistant/chat — the engine's only endpoint in phase 2
 * (section 5.3).
 *
 * Stateless: the browser resends the last 20 turns plus the toolboxes it
 * believes are open; the server re-checks those against permissions, runs at
 * most six model rounds, and answers with the reply, any client effects, no
 * pending actions yet (phase 3) and the open-toolbox list.
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createToolChat } from '@/lib/ai/tool-chat'
import { loadAiConfig } from '@/lib/ai/config'
import { logAiUsage } from '@/lib/ai/generate'
import { hasPermission } from '@/lib/permissions'
import { loadAssistantSession } from '@/lib/assistant/access'
import { planTurn, runAssistantTurn } from '@/lib/assistant/run'
import type { ChatReply, TranscriptMessage } from '@/lib/assistant/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** One message is one sentence; 40 turns of history is the browser's cap. */
const MAX_HISTORY_MESSAGES = 40

/** The assistant answers at 0.2 (section 16), not the chatbot's 0.7. */
const ASSISTANT_TEMPERATURE = 0.2

const requestSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            role: z.enum(['user', 'model']),
            parts: z.string().min(1).max(4000),
          })
          .passthrough()
      )
      .min(1)
      .max(MAX_HISTORY_MESSAGES + 1),
    timezone: z.string().min(1).max(64).optional(),
    pathname: z.string().min(1).max(300).optional(),
    via: z.enum(['text', 'voice']).optional(),
    toolboxes: z.array(z.string().min(1).max(40)).max(13).optional(),
  })
  .refine((data) => data.messages[data.messages.length - 1].role === 'user', {
    message: 'The last message must be the new user turn',
    path: ['messages'],
  })

const NO_KEY =
  'I can’t answer yet: no AI key is configured for this workspace.'

const NO_KEY_SETUP_HINT = ' Add one in AI Agent → Setup.'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const {
    messages,
    timezone = 'UTC',
    pathname = '/admin',
    toolboxes = [],
  } = parsed.data

  const session = await loadAssistantSession({ timezone, pathname })
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const canOpenSetup =
    session.isOwner || hasPermission(session.permissions, 'ai_agent', 'view')

  const config = await loadAiConfig(session.businessId)
  if (!config || !config.apiKey) {
    return NextResponse.json(
      { error: NO_KEY + (canOpenSetup ? NO_KEY_SETUP_HINT : ''), canOpenSetup },
      { status: 503 }
    )
  }

  const now = new Date()
  const plan = planTurn(session, toolboxes, now)

  const history: TranscriptMessage[] = messages
    .slice(0, -1)
    .slice(-MAX_HISTORY_MESSAGES)
    .map((message) => ({ role: message.role, parts: message.parts }))
  const userText = messages[messages.length - 1].parts

  const chat = createToolChat(config, {
    system: plan.system,
    history,
    temperature: ASSISTANT_TEMPERATURE,
  })

  // Bound the whole turn against the platform limit with a little slack, so
  // a hung provider call cannot eat the entire budget.
  const signal = AbortSignal.timeout(55_000)
  const startedAt = Date.now()

  try {
    const outcome = await runAssistantTurn({
      chat,
      session,
      plan,
      userText,
      signal,
    })

    await logAiUsage({
      businessId: session.businessId,
      mode: 'assistant',
      provider: config.provider,
      model: config.model,
      usage: outcome.usage,
      latencyMs: Date.now() - startedAt,
      success: true,
    })

    const reply: ChatReply = {
      reply: outcome.reply,
      effects: outcome.effects,
      actions: outcome.actions,
      toolboxes: outcome.toolboxes,
    }
    return NextResponse.json(reply)
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'The assistant could not reach the AI provider.'

    await logAiUsage({
      businessId: session.businessId,
      mode: 'assistant',
      provider: config.provider,
      model: config.model,
      usage: null,
      latencyMs: Date.now() - startedAt,
      success: false,
      errorMessage: message,
    })

    return NextResponse.json({ error: message, canOpenSetup }, { status: 502 })
  }
}
