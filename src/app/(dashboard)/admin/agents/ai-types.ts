export type AiProvider = 'google' | 'openai' | 'anthropic'

export interface AiProviderMeta {
  id: AiProvider
  label: string
  defaultModel: string
  models: string[]
  keyPlaceholder: string
  keyUrl: string
  docsLabel: string
}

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
  using_env_key: boolean
  updated_at: string | null
}

export interface KnowledgeDoc {
  id: string
  business_id: string
  title: string
  content: string
  chunk_count: number
  source_type?: 'manual' | 'website_import'
  source_url?: string | null
  source_hash?: string | null
  source_metadata?: Record<string, unknown>
  website_import_id?: string | null
  crawl_version?: number | null
  imported_at?: string | null
  created_at: string
  updated_at: string
}

export interface UsageTotals {
  calls: number
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  failures: number
  avg_latency_ms: number
}

export interface UsageRow {
  id: string
  mode: string
  provider: string
  model: string
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  latency_ms: number | null
  success: boolean
  error_message: string | null
  created_at: string
}

export interface UsageResponse {
  days: number
  totals: UsageTotals
  series: Array<{ date: string; calls: number; tokens: number }>
  by_mode: Array<{ mode: string; calls: number; tokens: number }>
  by_model: Array<{ model: string; calls: number; tokens: number; provider: string }>
  recent: UsageRow[]
}

export interface PlaygroundTurn {
  role: 'user' | 'assistant'
  content: string
  meta?: {
    latency_ms?: number
    total_tokens?: number
    model?: string
    handoff?: boolean
    sources?: Array<{ id: string; title: string; rank: number }>
    error?: boolean
  }
}
