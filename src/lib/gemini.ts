import { GoogleGenerativeAI } from '@google/generative-ai'

const apiKey = process.env.GOOGLE_AI_API_KEY || ''

export function getGemini() {
  if (!apiKey) throw new Error('GOOGLE_AI_API_KEY not configured')
  return new GoogleGenerativeAI(apiKey)
}

export function getGeminiModel(model?: string) {
  const genAI = getGemini()
  return genAI.getGenerativeModel({ model: model || process.env.GOOGLE_AI_MODEL || 'gemini-3.1-flash-lite' })
}
