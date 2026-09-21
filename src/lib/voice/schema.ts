import { z } from 'zod'

// Empty/null overrides inherit; false and zero remain intentional overrides.
export const voiceOverridesSchema = z.object({
  provider: z.enum(['google', 'openai', 'anthropic']).optional(),
  model: z.string().trim().min(1).max(200).optional(),
  system_prompt: z.string().max(16000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  use_knowledge_base: z.boolean().optional(),
  agent_id: z.string().uuid().optional(),
}).strict()
export type VoiceOverrides = z.infer<typeof voiceOverridesSchema>

export const voicePatchSchema = z.object({
  enabled: z.boolean().optional(),
  widget_enabled: z.boolean().optional(),
  dograh_origin: z.string().url().optional(),
  trigger_id: z.string().uuid().nullable().optional(),
  widget_script_url: z.string().url().nullable().optional(),
  api_key: z.string().trim().max(4096).nullable().optional(),
  override_api_key: z.string().trim().max(4096).nullable().optional(),
  overrides: voiceOverridesSchema.optional(),
  rotate_bridge_key: z.boolean().optional(),
}).strict()

export const callRequestSchema = z.object({
  phone_number: z.string().regex(/^\+[1-9]\d{6,14}$/, 'Use an international phone number, for example +14155550100.'),
  request_id: z.string().uuid(),
  lead_id: z.string().uuid().optional(),
}).strict()

export function trustedDograhOrigin(value: string): string {
  const url = new URL(value)
  const allowed = (process.env.DOGRAH_ALLOWED_ORIGINS || 'https://api.dograh.com').split(',').map(s => s.trim())
  if (url.protocol !== 'https:' || url.username || url.password || !allowed.includes(url.origin)) {
    throw new Error('Dograh origin must be HTTPS and listed in DOGRAH_ALLOWED_ORIGINS.')
  }
  if (url.pathname !== '/' || url.search || url.hash) throw new Error('Enter the Dograh origin without a path.')
  return url.origin
}

export function trustedWidgetUrl(value: string): string {
  const url = new URL(value)
  const allowed = (process.env.DOGRAH_WIDGET_ORIGINS || 'https://app.dograh.com,https://api.dograh.com').split(',').map(s => s.trim())
  if (url.protocol !== 'https:' || url.username || url.password || !allowed.includes(url.origin) || !url.pathname.endsWith('/dograh-widget.js')) {
    throw new Error('Use a Dograh widget script URL from a configured DOGRAH_WIDGET_ORIGINS origin.')
  }
  return url.href
}
