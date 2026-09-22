import { z } from 'zod'
import type { AiConfig } from '@/lib/ai/types'

const toolCall = z.object({ id: z.string(), type: z.literal('function'), function: z.object({ name: z.string(), arguments: z.string() }) }).passthrough()
export const completionSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['system', 'developer', 'user', 'assistant', 'tool']),
    content: z.union([z.string(), z.array(z.object({ type: z.literal('text'), text: z.string() }))]).nullable().optional(),
    tool_calls: z.array(toolCall).optional(), tool_call_id: z.string().optional(),
  }).passthrough()).min(1).max(200),
  tools: z.array(z.object({ type: z.literal('function'), function: z.object({ name: z.string(), description: z.string().optional(), parameters: z.record(z.unknown()).optional() }).passthrough() })).max(100).optional(),
  tool_choice: z.union([z.enum(['auto', 'none', 'required']), z.object({ type: z.literal('function'), function: z.object({ name: z.string() }) })]).optional(),
  stream: z.boolean().optional(),
}).passthrough()
export type CompletionRequest = z.infer<typeof completionSchema>
export function textContent(value: CompletionRequest['messages'][number]['content']) {
  return typeof value === 'string' ? value : value?.map(p => p.text).join('\n') || ''
}

export function anthropicBody(config: AiConfig, body: CompletionRequest) {
  const system = body.messages.filter(m => m.role === 'system' || m.role === 'developer').map(m => textContent(m.content)).join('\n\n')
  const messages: { role: string; content: Record<string, unknown>[] }[] = []
  for (const message of body.messages) {
    if (message.role === 'system' || message.role === 'developer') continue
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    const content: Record<string, unknown>[] = []
    if (message.role === 'tool') {
      if (!message.tool_call_id) throw new Error('Tool result requires an ID')
      content.push({ type: 'tool_result', tool_use_id: message.tool_call_id, content: textContent(message.content) })
    } else {
      const text = textContent(message.content)
      if (text) content.push({ type: 'text', text })
      for (const call of message.tool_calls || []) content.push({ type: 'tool_use', id: call.id, name: call.function.name, input: JSON.parse(call.function.arguments) })
    }
    if (!content.length) continue
    if (messages.at(-1)?.role === role) messages[messages.length - 1].content.push(...content)
    else messages.push({ role, content })
  }
  const choice = body.tool_choice
  return {
    model: config.model, system, messages, stream: body.stream ?? false,
    max_tokens: 2048, temperature: Math.min(config.temperature, 1),
    ...(body.tools?.length ? { tools: body.tools.map(t => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters || { type: 'object', properties: {} } })),
      ...(choice ? { tool_choice: typeof choice === 'object' ? { type: 'tool', name: choice.function.name } : { type: choice === 'required' ? 'any' : choice } } : {}) } : {}),
  }
}

function finishReason(reason: string) { return reason === 'tool_use' ? 'tool_calls' : reason === 'max_tokens' ? 'length' : 'stop' }

export async function voiceCompletion(config: AiConfig, body: CompletionRequest, signal: AbortSignal): Promise<Response> {
  const anthropic = config.provider === 'anthropic'
  const endpoint = anthropic ? 'https://api.anthropic.com/v1/messages' : config.provider === 'google'
    ? 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' : 'https://api.openai.com/v1/chat/completions'
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (anthropic) { headers['x-api-key'] = config.apiKey!; headers['anthropic-version'] = '2023-06-01' }
  else headers.Authorization = `Bearer ${config.apiKey}`
  const payload = anthropic ? anthropicBody(config, body) : {
    model: config.model, messages: body.messages, tools: body.tools, tool_choice: body.tool_choice,
    stream: body.stream ?? false, temperature: config.temperature, max_tokens: 2048,
  }
  const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(payload), signal, redirect: 'error' })
  if (!response.ok) return Response.json({ error: { message: 'The configured AI provider rejected the voice request. Check its credentials, model and limits.', type: 'provider_error' } }, { status: response.status === 429 ? 429 : 502 })
  const responseHeaders = { 'Content-Type': body.stream ? 'text/event-stream' : 'application/json', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }
  if (!anthropic) return new Response(response.body, { headers: responseHeaders })
  if (!body.stream) {
    const data = await response.json()
    const calls = (data.content || []).filter((b: { type: string }) => b.type === 'tool_use').map((b: { id: string; name: string; input: unknown }) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input) } }))
    return Response.json({ id: data.id, object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: config.model, choices: [{ index: 0, message: { role: 'assistant', content: (data.content || []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('') || null, ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: finishReason(data.stop_reason) }], usage: { prompt_tokens: data.usage?.input_tokens || 0, completion_tokens: data.usage?.output_tokens || 0, total_tokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0) } }, { headers: responseHeaders })
  }
  if (!response.body) throw new Error('Provider returned no stream')
  return new Response(response.body.pipeThrough(anthropicStream(config.model)), { headers: responseHeaders })
}

// Translate incrementally, retaining split UTF-8 and SSE frames across chunks.
export function anthropicStream(model: string) {
  const decoder = new TextDecoder(); const encoder = new TextEncoder()
  let buffer = ''; let id = 'voice'; let toolIndex = -1
  const toolIndices = new Map<number, number>()
  const chunk = (delta: unknown, finish: string | null = null) => `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(bytes, controller) {
      buffer = (buffer + decoder.decode(bytes, { stream: true })).replace(/\r\n/g, '\n')
      let boundary: number
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const event = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2)
        const json = event.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n')
        if (!json) continue
        const data = JSON.parse(json)
        let output = ''
        if (data.type === 'message_start') { id = data.message.id; output = chunk({ role: 'assistant', content: '' }) }
        if (data.type === 'content_block_start' && data.content_block.type === 'tool_use') {
          toolIndices.set(data.index, ++toolIndex)
          output = chunk({ tool_calls: [{ index: toolIndex, id: data.content_block.id, type: 'function', function: { name: data.content_block.name, arguments: '' } }] })
        }
        if (data.type === 'content_block_delta') {
          if (data.delta.type === 'text_delta') output = chunk({ content: data.delta.text })
          if (data.delta.type === 'input_json_delta') output = chunk({ tool_calls: [{ index: toolIndices.get(data.index), function: { arguments: data.delta.partial_json } }] })
        }
        if (data.type === 'message_delta') output = chunk({}, finishReason(data.delta.stop_reason))
        if (data.type === 'message_stop') output = 'data: [DONE]\n\n'
        if (data.type === 'error') throw new Error('AI stream failed')
        if (output) controller.enqueue(encoder.encode(output))
      }
    },
  })
}
