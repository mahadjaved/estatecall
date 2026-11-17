/**
 * Generation engine — the single entry point used by the playground, the
 * inbox draft button and the WhatsApp auto-reply bot.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import { generateAnthropic, generateGoogle, generateOpenAi } from './providers'
import { searchKnowledge, formatKnowledgeContext } from './knowledge'
import {
  AiError,
  type AiConfig,
  type AiUsage,
  type ChatMessage,
  type GenerateResult,
} from './types'

export const HANDOFF_SENTINEL = '[[HANDOFF]]'

const DEFAULT_TIMEOUT_MS = 30_000

export function aiRequestTimeoutMs(): number {
  const raw = Number(process.env.AI_REQUEST_TIMEOUT_MS)
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TIMEOUT_MS
}

export interface BuildPromptArgs {
  businessName: string
  systemPrompt: string | null
  knowledge?: string
  listings?: string
  /** Auto-reply mode teaches the handoff protocol; draft/playground do not. */
  autoReply: boolean
}

/**
 * Compose the system prompt from a fixed scaffold plus the business's own
 * instructions, so behaviour stays predictable regardless of what was typed.
 */
export function buildSystemPrompt(args: BuildPromptArgs): string {
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })

  const parts: string[] = [
    `You are the AI assistant for ${args.businessName}.`,
    `Today's date is ${today}.`,
    '',
    'STYLE:',
    '- Write in plain text. Never use markdown, asterisks or headings.',
    '- Be concise and friendly; these replies are read on WhatsApp.',
    '- Never invent facts, prices, availability or policies.',
    "- If you do not know something, say so plainly.",
  ]

  if (args.systemPrompt?.trim()) {
    parts.push('', 'BUSINESS INSTRUCTIONS:', args.systemPrompt.trim())
  }

  if (args.knowledge?.trim()) {
    parts.push(
      '',
      'KNOWLEDGE BASE:',
      'Answer using the excerpts below when they are relevant. Do not mention that you were given excerpts.',
      args.knowledge.trim()
    )
  }

  if (args.listings?.trim()) {
    parts.push('', 'CURRENT LISTINGS:', args.listings.trim())
  }

  if (args.autoReply) {
    parts.push(
      '',
      'HANDOFF PROTOCOL:',
      `If the customer asks something you cannot answer confidently, requests a human, complains, or raises a legal, payment or safety issue, reply with exactly ${HANDOFF_SENTINEL} and nothing else.`,
      'A teammate will then take over the conversation.'
    )
  }

  return parts.join('\n')
}

/** Strip the handoff sentinel and report whether it was present. */
export function parseGeneration(raw: string, usage: AiUsage | null = null): GenerateResult {
  const handoff = raw.includes(HANDOFF_SENTINEL)
  const text = raw.split(HANDOFF_SENTINEL).join('').trim()
  return { text, handoff, usage }
}

export interface GenerateArgs {
  config: AiConfig
  systemPrompt: string
  messages: ChatMessage[]
}

export async function generateReply({ config, systemPrompt, messages }: GenerateArgs): Promise<GenerateResult> {
  if (!config.apiKey) {
    throw new AiError('No API key is configured for the selected AI provider.', {
      code: 'missing_key',
      status: 400,
    })
  }

  const args = {
    apiKey: config.apiKey,
    model: config.model,
    systemPrompt,
    messages,
    temperature: config.temperature,
    timeoutMs: aiRequestTimeoutMs(),
  }

  switch (config.provider) {
    case 'google':
      return parseGeneration(...unwrap(await generateGoogle(args)))
    case 'openai':
      return parseGeneration(...unwrap(await generateOpenAi(args)))
    case 'anthropic':
      return parseGeneration(...unwrap(await generateAnthropic(args)))
    default:
      throw new AiError(`Unsupported AI provider: ${config.provider}`, {
        code: 'unsupported_provider',
        status: 400,
      })
  }
}

function unwrap(result: { text: string; usage: AiUsage | null }): [string, AiUsage | null] {
  return [result.text, result.usage]
}

/** Gather knowledge context for a question, honouring the config toggle.
 *
 * Pass `agentId` to also include agent-scoped knowledge documents alongside
 * business-wide ones.
 */
export async function knowledgeContextFor(
  config: AiConfig,
  question: string,
  agentId?: string | null,
  /** Drop documents scraped from the realtor's external site. Set when the
   *  built-in listing database is the authoritative inventory, so the two
   *  sources cannot be mixed in one answer. */
  excludeWebsiteImport = false
): Promise<string> {
  if (!config.useKnowledgeBase) return ''
  const hits = await searchKnowledge(config.businessId, question, {
    limit: 4,
    agentId: agentId ?? null,
    excludeWebsiteImport,
  })
  return formatKnowledgeContext(hits)
}

export interface LogUsageArgs {
  businessId: string
  contactId?: string | null
  mode: 'auto_reply' | 'draft' | 'playground' | 'test' | 'website_import' | 'assistant'
  provider: string
  model: string
  usage: AiUsage | null
  latencyMs: number
  success: boolean
  errorMessage?: string | null
}

/** Record a call for the Usage tab. Never throws — logging must not break replies. */
export async function logAiUsage(args: LogUsageArgs): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  const { error } = await supabase.from('ai_usage_log').insert({
    business_id: args.businessId,
    contact_id: args.contactId || null,
    mode: args.mode,
    provider: args.provider,
    model: args.model,
    prompt_tokens: args.usage?.promptTokens ?? 0,
    completion_tokens: args.usage?.completionTokens ?? 0,
    total_tokens: args.usage?.totalTokens ?? 0,
    latency_ms: Math.round(args.latencyMs),
    success: args.success,
    error_message: args.errorMessage ?? null,
  })

  if (error) console.error('[ai] failed to log usage:', error.message)
}
