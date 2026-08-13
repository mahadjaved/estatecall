/**
 * Shared types for the AI Agent suite (bring-your-own-key).
 *
 * One provider-agnostic surface so the playground, the inbox draft button and
 * the WhatsApp auto-reply bot all call `generateReply` without caring whether
 * the business is on Google Gemini, OpenAI or Anthropic.
 */

export type AiProvider = 'google' | 'openai' | 'anthropic'

export const AI_PROVIDERS: AiProvider[] = ['google', 'openai', 'anthropic']

export interface AiProviderMeta {
  id: AiProvider
  label: string
  defaultModel: string
  models: string[]
  keyPlaceholder: string
  keyUrl: string
  docsLabel: string
}

/** Presentation metadata for the Setup screen. Models stay free text — IDs churn. */
export const AI_PROVIDER_META: Record<AiProvider, AiProviderMeta> = {
  google: {
    id: 'google',
    label: 'Google',
    defaultModel: 'gemini-2.0-flash',
    models: ['gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-pro', 'gemini-1.5-flash'],
    keyPlaceholder: 'AIza…',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    docsLabel: 'Google AI Studio',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    keyPlaceholder: 'sk-…',
    keyUrl: 'https://platform.openai.com/api-keys',
    docsLabel: 'OpenAI dashboard',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    defaultModel: 'claude-3-5-haiku-latest',
    models: ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'],
    keyPlaceholder: 'sk-ant-…',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    docsLabel: 'Anthropic console',
  },
}

/** Business AI setup, ready to use. `apiKey` is the plaintext BYO key. */
export interface AiConfig {
  id: string
  businessId: string
  provider: AiProvider
  model: string
  apiKey: string | null
  systemPrompt: string | null
  temperature: number
  isActive: boolean
  autoReplyEnabled: boolean
  autoReplyMaxPerConversation: number
  useKnowledgeBase: boolean
}

/** Config shape returned to the browser — the key is never included. */
export interface PublicAiConfig {
  id: string | null
  business_id: string
  provider: AiProvider
  model: string
  system_prompt: string | null
  temperature: number
  is_active: boolean
  auto_reply_enabled: boolean
  auto_reply_max_per_conversation: number
  use_knowledge_base: boolean
  has_api_key: boolean
  api_key_preview: string | null
  /** True when the key comes from GOOGLE_AI_API_KEY rather than the database. */
  using_env_key: boolean
  updated_at: string | null
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface AiUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface ProviderArgs {
  apiKey: string
  model: string
  systemPrompt: string
  messages: ChatMessage[]
  temperature: number
  timeoutMs: number
}

export interface ProviderResult {
  text: string
  usage: AiUsage | null
}

export interface GenerateResult {
  text: string
  /** True when the model asked to hand the conversation to a human. */
  handoff: boolean
  usage: AiUsage | null
}

export type AiErrorCode =
  | 'not_configured'
  | 'missing_key'
  | 'invalid_key'
  | 'rate_limited'
  | 'timeout'
  | 'network_error'
  | 'empty_response'
  | 'unsupported_provider'
  | 'provider_error'

/** Typed error for every AI failure mode; `status` maps to an HTTP response. */
export class AiError extends Error {
  code: AiErrorCode
  status: number

  constructor(message: string, options: { code: AiErrorCode; status?: number }) {
    super(message)
    this.name = 'AiError'
    this.code = options.code
    this.status = options.status ?? 500
  }
}

export interface KnowledgeHit {
  id: string
  document_id: string
  title: string
  content: string
  rank: number
  sourceType?: string
}
