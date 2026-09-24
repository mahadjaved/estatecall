import { z } from 'zod'
export const voiceOverridesSchema = z.object({
  provider: z.enum(['google', 'openai', 'anthropic']).optional(), model: z.string().trim().min(1).max(200).optional(),
  system_prompt: z.string().max(16000).optional(), temperature: z.number().min(0).max(2).optional(),
  use_knowledge_base: z.boolean().optional(), agent_id: z.string().uuid().optional(),
}).strict()
export type VoiceOverrides = z.infer<typeof voiceOverridesSchema>
export const voicePatchSchema = z.object({
  enabled: z.boolean().optional(), display_name: z.string().trim().min(1).max(80).optional(), greeting: z.string().trim().min(1).max(600).optional(),
  language: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/).optional(),
  stt_provider: z.enum(['openai', 'deepgram']).optional(), stt_model: z.string().trim().min(1).max(100).optional(),
  tts_provider: z.enum(['openai', 'elevenlabs', 'cartesia']).optional(), tts_model: z.string().trim().min(1).max(100).optional(),
  voice_id: z.string().trim().min(1).max(200).optional(), speech_rate: z.number().min(0.8).max(1.2).optional(),
  interruptible: z.boolean().optional(), silence_timeout: z.number().int().min(10).max(120).optional(),
  max_duration: z.number().int().min(30).max(900).optional(), max_concurrent: z.number().int().min(1).max(10).optional(),
  daily_limit: z.number().int().min(1).max(1000).optional(), accent_color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  stt_api_key: z.string().trim().max(4096).nullable().optional(), tts_api_key: z.string().trim().max(4096).nullable().optional(),
  override_api_key: z.string().trim().max(4096).nullable().optional(), overrides: voiceOverridesSchema.optional(),
}).strict()
export const sessionRequestSchema = z.object({
  slug: z.string().trim().min(1).max(200), visitor_id: z.string().uuid(), request_id: z.string().uuid(),
  context_listing_id: z.string().uuid().nullable().optional(),
  messages: z.array(z.object({ role: z.enum(['user', 'model']), parts: z.string().max(4000) })).max(20).default([]),
}).strict()
export const offerSchema = z.object({ type: z.literal('offer'), sdp: z.string().min(1).max(64000) }).strict()
export const transcriptSchema = z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000), timestamp: z.string().max(40) })).max(500)
