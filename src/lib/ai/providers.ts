/**
 * Provider adapters — Google Gemini, OpenAI and Anthropic behind one contract.
 *
 * Each adapter takes ProviderArgs and returns { text, usage }, throwing a typed
 * AiError on failure so callers can branch on `code` instead of parsing strings.
 */

import {
  AiError,
  type AiUsage,
  type ChatMessage,
  type ProviderArgs,
  type ProviderResult,
} from './types'

const MAX_OUTPUT_TOKENS = 1024

/** Providers reject two consecutive turns with the same role — merge them. */
export function mergeConsecutive(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const msg of messages) {
    const last = out[out.length - 1]
    if (last && last.role === msg.role) last.content = `${last.content}\n\n${msg.content}`
    else out.push({ ...msg })
  }
  return out
}

export function normalizeUsage(raw: { prompt?: unknown; completion?: unknown; total?: unknown }): AiUsage | null {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
  const promptTokens = num(raw.prompt)
  const completionTokens = num(raw.completion)
  const total = num(raw.total)
  const totalTokens = total > 0 ? total : promptTokens + completionTokens
  if (!promptTokens && !completionTokens && !totalTokens) return null
  return { promptTokens, completionTokens, totalTokens }
}

function toNetworkError(err: unknown): AiError {
  if (err instanceof DOMException && err.name === 'TimeoutError') {
    return new AiError('The AI provider took too long to respond.', { code: 'timeout', status: 504 })
  }
  const msg = err instanceof Error ? err.message : String(err)
  return new AiError(`Could not reach the AI provider: ${msg}`, { code: 'network_error', status: 502 })
}

async function providerHttpError(provider: string, res: Response): Promise<AiError> {
  let detail = ''
  try {
    const body = (await res.json()) as { error?: { message?: string } | string }
    detail = typeof body?.error === 'string' ? body.error : body?.error?.message ?? ''
  } catch {
    /* non-JSON body — fall back to the status line */
  }

  const message = detail || `${provider} returned HTTP ${res.status}.`

  if (res.status === 401 || res.status === 403) {
    return new AiError(`${provider} rejected the API key: ${message}`, { code: 'invalid_key', status: 401 })
  }
  if (res.status === 429) {
    return new AiError(`${provider} rate limit reached: ${message}`, { code: 'rate_limited', status: 429 })
  }
  return new AiError(message, { code: 'provider_error', status: 502 })
}

/* ------------------------------------------------------------------ */
/* Google Gemini                                                       */
/* ------------------------------------------------------------------ */

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> }
    finishReason?: string
  }>
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number }
}

export async function generateGoogle(args: ProviderArgs): Promise<ProviderResult> {
  const { apiKey, model, systemPrompt, messages, temperature, timeoutMs } = args

  // Gemini uses "model" for assistant turns and takes the system prompt in a
  // dedicated field rather than as a message.
  const contents = mergeConsecutive(messages).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }))

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`

  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: { temperature, maxOutputTokens: MAX_OUTPUT_TOKENS },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) throw await providerHttpError('Google Gemini', res)

  const data = (await res.json().catch(() => null)) as GeminiResponse | null

  if (data?.promptFeedback?.blockReason) {
    throw new AiError(`Gemini blocked the prompt (${data.promptFeedback.blockReason}).`, {
      code: 'provider_error',
      status: 422,
    })
  }

  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
  if (!text.trim()) {
    const reason = data?.candidates?.[0]?.finishReason
    throw new AiError(
      reason === 'MAX_TOKENS'
        ? 'Gemini hit the output token limit before producing a reply.'
        : 'Gemini returned an empty response.',
      { code: 'empty_response', status: 502 }
    )
  }

  return {
    text,
    usage: normalizeUsage({
      prompt: data?.usageMetadata?.promptTokenCount,
      completion: data?.usageMetadata?.candidatesTokenCount,
      total: data?.usageMetadata?.totalTokenCount,
    }),
  }
}

/* ------------------------------------------------------------------ */
/* OpenAI                                                              */
/* ------------------------------------------------------------------ */

interface OpenAiResponse {
  choices?: Array<{ message?: { content?: string } }>
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
}

export async function generateOpenAi(args: ProviderArgs): Promise<ProviderResult> {
  const { apiKey, model, systemPrompt, messages, temperature, timeoutMs } = args

  let res: Response
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: systemPrompt }, ...mergeConsecutive(messages)],
        temperature,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) throw await providerHttpError('OpenAI', res)

  const data = (await res.json().catch(() => null)) as OpenAiResponse | null
  const text = data?.choices?.[0]?.message?.content || ''
  if (!text.trim()) throw new AiError('OpenAI returned an empty response.', { code: 'empty_response', status: 502 })

  return {
    text,
    usage: normalizeUsage({
      prompt: data?.usage?.prompt_tokens,
      completion: data?.usage?.completion_tokens,
      total: data?.usage?.total_tokens,
    }),
  }
}

/* ------------------------------------------------------------------ */
/* Anthropic                                                           */
/* ------------------------------------------------------------------ */

interface AnthropicResponse {
  content?: Array<{ type?: string; text?: string }>
  usage?: { input_tokens?: number; output_tokens?: number }
}

export async function generateAnthropic(args: ProviderArgs): Promise<ProviderResult> {
  const { apiKey, model, systemPrompt, messages, temperature, timeoutMs } = args

  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        system: systemPrompt,
        messages: mergeConsecutive(messages),
        temperature,
        max_tokens: MAX_OUTPUT_TOKENS,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) throw await providerHttpError('Anthropic', res)

  const data = (await res.json().catch(() => null)) as AnthropicResponse | null
  const text = (data?.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text || '')
    .join('')

  if (!text.trim()) throw new AiError('Anthropic returned an empty response.', { code: 'empty_response', status: 502 })

  return {
    text,
    usage: normalizeUsage({
      prompt: data?.usage?.input_tokens,
      completion: data?.usage?.output_tokens,
    }),
  }
}
