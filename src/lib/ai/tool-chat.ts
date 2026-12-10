import type { Content, FunctionDeclaration } from '@google/generative-ai'
import type { AiConfig, AiUsage } from './types'
import { voiceCompletion, type CompletionRequest } from '@/lib/voice/completions'
import { getGeminiModel } from '@/lib/gemini'
import type { TranscriptMessage } from '@/lib/assistant/types'

/**
 * Google's schemas shout their types (`OBJECT`); the OpenAI and Anthropic
 * wire formats want them lowercased. Shared by both tool-chat factories.
 */
export const lowerSchema = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(lowerSchema)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toLowerCase() : lowerSchema(v)]))
  return value
}

/** Adapt the shared providers to the existing CRM tool execution loop. */
export function createProviderToolChat(config: AiConfig, system: string, history: { role: string; parts: string }[], declarations: unknown[]) {
  const messages: CompletionRequest['messages'] = [{ role: 'system', content: system }, ...history.map(m => ({ role: (m.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user', content: m.parts }))]
  const tools = declarations.map(d => ({ type: 'function' as const, function: lowerSchema(d) as NonNullable<CompletionRequest['tools']>[number]['function'] }))
  let pending: { id: string; function: { name: string; arguments: string } }[] = []
  return { async sendMessage(input: string | { functionResponse: { name: string; response: unknown } }[]) {
    if (typeof input === 'string') messages.push({ role: 'user', content: input })
    else {
      const remaining = [...pending]
      for (const result of input) {
        const index = remaining.findIndex(c => c.function.name === result.functionResponse.name)
        if (index < 0) throw new Error('Unexpected tool response')
        const [call] = remaining.splice(index, 1)
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result.functionResponse.response) })
      }
    }
    const response = await voiceCompletion(config, { messages, tools, stream: false }, AbortSignal.timeout(30000))
    if (!response.ok) throw new Error('The AI provider could not answer. Check shared AI settings.')
    const data = await response.json()
    const message = data.choices?.[0]?.message
    if (!message) throw new Error('AI provider returned no message')
    messages.push(message)
    pending = message.tool_calls || []
    return { response: { text: () => typeof message.content === 'string' ? message.content : '', functionCalls: () => pending.length ? pending.map(c => ({ name: c.function.name, args: JSON.parse(c.function.arguments) })) : undefined } }
  } }
}

// -----------------------------------------------------------------------
// The assistant's engine chat (phase 2).
//
// Unlike `createProviderToolChat`, this factory keeps the transcript itself
// and takes the tool list with *every* round, so the list can grow in the
// middle of a task when the model opens a toolbox (section 5.2). Google goes
// through `generateContent` per round rather than `startChat`, which would
// fix the tool list at chat creation; OpenAI and Anthropic go through the
// same `voiceCompletion` call as above. Every round reports token usage so
// the route can log it to `ai_usage_log`.
// -----------------------------------------------------------------------

/** A tool result fed back to the model after the tool has run. */
export interface FunctionResponseInput {
  functionResponse: { name: string; response: unknown }
}

export interface ToolChatCall {
  name: string
  args: Record<string, unknown>
}

export interface ToolChatReply {
  text: string
  /** Present when the model asked for tools this round. */
  functionCalls?: ToolChatCall[]
  usage: AiUsage | null
}

export interface ToolChatOptions {
  system: string
  /** Turns already spoken, oldest first (the browser resends the last 20). */
  history: TranscriptMessage[]
  /** Overrides the workspace temperature for this message only. */
  temperature?: number
}

export interface ToolChat {
  /**
   * One model round. `tools` is the declaration list for this round and may
   * differ from the previous one; `signal` bounds it against the route's
   * deadline.
   */
  sendMessage(
    input: string | FunctionResponseInput[],
    tools: unknown[],
    signal?: AbortSignal
  ): Promise<ToolChatReply>
}

/** Gemini's `response` field must be a JSON object. */
function asResponseObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  return { value }
}

/** A malformed argument string must not crash the turn; zod reports it. */
function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function createGoogleToolChat(config: AiConfig, options: ToolChatOptions): ToolChat {
  const model = getGeminiModel(config.model, config.apiKey || undefined)
  const temperature = options.temperature ?? config.temperature
  const contents: Content[] = options.history.map((turn) => ({
    role: turn.role === 'model' ? 'model' : 'user',
    parts: [{ text: turn.parts }],
  }))

  return {
    async sendMessage(input, tools, signal) {
      if (typeof input === 'string') {
        contents.push({ role: 'user', parts: [{ text: input }] })
      } else {
        contents.push({
          role: 'user',
          parts: input.map((item) => ({
            functionResponse: {
              name: item.functionResponse.name,
              response: asResponseObject(item.functionResponse.response),
            },
          })),
        })
      }

      const result = await model.generateContent(
        {
          contents,
          systemInstruction: { role: 'system', parts: [{ text: options.system }] },
          tools: tools.length ? [{ functionDeclarations: tools as FunctionDeclaration[] }] : undefined,
          generationConfig: { temperature },
        },
        signal ? { signal } : undefined
      )

      const parts = result.response.candidates?.[0]?.content?.parts ?? []
      let text = ''
      const functionCalls: ToolChatCall[] = []
      for (const part of parts) {
        if (part.text) text += part.text
        if (part.functionCall) {
          functionCalls.push({
            name: part.functionCall.name,
            args: (part.functionCall.args ?? {}) as Record<string, unknown>,
          })
        }
      }
      // The model's turn has to stay in the transcript: Gemini matches the
      // function responses that follow to the calls in the turn before them.
      if (functionCalls.length) contents.push({ role: 'model', parts })

      const meta = result.response.usageMetadata
      const usage: AiUsage | null = meta
        ? {
            promptTokens: meta.promptTokenCount ?? 0,
            completionTokens: meta.candidatesTokenCount ?? 0,
            totalTokens: meta.totalTokenCount ?? 0,
          }
        : null

      return { text: text.trim(), functionCalls: functionCalls.length ? functionCalls : undefined, usage }
    },
  }
}

function createOpenAiToolChat(config: AiConfig, options: ToolChatOptions): ToolChat {
  // voiceCompletion reads the temperature off the config, so an override is a
  // shallow copy rather than a new parameter on the shared call.
  const effective: AiConfig =
    options.temperature === undefined ? config : { ...config, temperature: options.temperature }
  const messages: CompletionRequest['messages'] = [
    { role: 'system', content: options.system },
    ...options.history.map((turn) => ({
      role: (turn.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user',
      content: turn.parts,
    })),
  ]
  let pending: { id: string; function: { name: string; arguments: string } }[] = []

  return {
    async sendMessage(input, tools, signal) {
      if (typeof input === 'string') {
        messages.push({ role: 'user', content: input })
      } else {
        const remaining = [...pending]
        for (const item of input) {
          const index = remaining.findIndex((call) => call.function.name === item.functionResponse.name)
          if (index < 0) throw new Error('Unexpected tool response')
          const [call] = remaining.splice(index, 1)
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(item.functionResponse.response),
          })
        }
      }

      const declarations = tools.map((declaration) => ({
        type: 'function' as const,
        function: lowerSchema(declaration) as NonNullable<CompletionRequest['tools']>[number]['function'],
      }))
      const response = await voiceCompletion(
        effective,
        { messages, tools: declarations, stream: false },
        signal ?? AbortSignal.timeout(30_000)
      )
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error?.message || 'The AI provider could not answer. Check shared AI settings.')
      }
      const data = await response.json()
      const message = data.choices?.[0]?.message
      if (!message) throw new Error('AI provider returned no message')
      messages.push(message)
      pending = message.tool_calls || []
      const functionCalls: ToolChatCall[] = pending.map((call) => ({
        name: call.function.name,
        args: parseArgs(call.function.arguments),
      }))
      const usage: AiUsage | null = data.usage
        ? {
            promptTokens: data.usage.prompt_tokens ?? 0,
            completionTokens: data.usage.completion_tokens ?? 0,
            totalTokens: data.usage.total_tokens ?? 0,
          }
        : null
      return {
        text: typeof message.content === 'string' ? message.content.trim() : '',
        functionCalls: functionCalls.length ? functionCalls : undefined,
        usage,
      }
    },
  }
}

/** The assistant's model loop handle (section 5.1). */
export function createToolChat(config: AiConfig, options: ToolChatOptions): ToolChat {
  return config.provider === 'google'
    ? createGoogleToolChat(config, options)
    : createOpenAiToolChat(config, options)
}
