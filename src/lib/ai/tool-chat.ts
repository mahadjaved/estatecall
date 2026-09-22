import type { AiConfig } from './types'
import { voiceCompletion, type CompletionRequest } from '@/lib/voice/completions'

/** Adapt the shared providers to the existing CRM tool execution loop. */
export function createProviderToolChat(config: AiConfig, system: string, history: { role: string; parts: string }[], declarations: unknown[]) {
  const messages: CompletionRequest['messages'] = [{ role: 'system', content: system }, ...history.map(m => ({ role: (m.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user', content: m.parts }))]
  const lowerSchema = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(lowerSchema)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toLowerCase() : lowerSchema(v)]))
    return value
  }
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
