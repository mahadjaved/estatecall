import { GoogleGenerativeAI } from '@google/generative-ai'

const apiKey = process.env.GOOGLE_AI_API_KEY || ''

export function getGemini(overrideKey?: string) {
  const key = overrideKey || apiKey
  if (!key) throw new Error('GOOGLE_AI_API_KEY not configured')
  return new GoogleGenerativeAI(key)
}

/**
 * Resolve a Gemini model. Both arguments are optional so existing callers keep
 * working; the AI Agent suite passes the business's configured model and its
 * own bring-your-own key.
 */
export function getGeminiModel(
  model?: string,
  overrideKey?: string,
  options?: { temperature?: number }
) {
  const genAI = getGemini(overrideKey)
  const temperature = options?.temperature
  return genAI.getGenerativeModel({
    model: model || process.env.GOOGLE_AI_MODEL || 'gemini-2.0-flash',
    ...(typeof temperature === 'number' && Number.isFinite(temperature)
      ? { generationConfig: { temperature } }
      : {}),
  })
}
