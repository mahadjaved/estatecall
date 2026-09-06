import type { ChatMessage } from './types'

const FOLLOW_UP_PATTERN =
  /^(?:and\b|also\b|what about\b|how about\b|tell me more\b|(?:can|could|would|will) you (?:show|give|tell)\b|(?:more\s+)?details?\b|(?:the\s+)?(?:first|second|third|fourth|fifth|last|former|latter)\b|(?:it|that|this|those|these|them|one|ones)\b|(?:its|their|the)\s+(?:price|location|address|features?|bedrooms?|bathrooms?|availability)\b)/i

const CONTEXT_ONLY_WORDS = new Set([
  'a', 'about', 'again', 'all', 'also', 'an', 'and', 'are', 'at', 'available',
  'availability', 'bath', 'bathroom', 'bathrooms', 'bed', 'bedroom', 'bedrooms',
  'can', 'could', 'detail', 'details', 'do', 'does', 'feature', 'features',
  'first', 'for', 'fourth', 'give', 'has', 'have', 'how', 'i', 'in', 'is',
  'it', 'its', 'last', 'listing', 'listings', 'location', 'me', 'more', 'of',
  'one', 'ones', 'price', 'property', 'properties', 'second', 'show', 'tell',
  'that', 'the', 'their', 'them', 'these', 'third', 'this', 'those', 'to',
  'want', 'what', 'where', 'which', 'with', 'would', 'you',
])

function words(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9]+/g) || []
}

/**
 * Whether a knowledge query depends on something mentioned in an earlier turn.
 * False positives are harmless: history is used only to retrieve source text,
 * never as evidence for the answer itself.
 */
export function isContextualFollowUp(message: string): boolean {
  const text = message.trim()
  if (!text) return false
  if (FOLLOW_UP_PATTERN.test(text)) return true

  const tokens = words(text)
  return tokens.length > 0 && tokens.length <= 10 && tokens.every((token) => CONTEXT_ONLY_WORDS.has(token))
}

/**
 * Build a retrieval query for the current turn. A standalone question is left
 * untouched. For a contextual follow-up ("the first one", "more details"),
 * recent turns are appended so lexical search can recover names, locations and
 * other identifiers from the conversation.
 *
 * Previous assistant text is deliberately only part of the search query. The
 * generated answer remains grounded in the knowledge chunks returned by the
 * database, so an earlier hallucination cannot become an authoritative fact.
 */
export function knowledgeQueryForTurn(
  incomingText: string,
  priorTurns: Array<Pick<ChatMessage, 'role' | 'content'>> = []
): string {
  const current = incomingText.trim()
  if (!current || !isContextualFollowUp(current)) return current

  const recentContext = priorTurns
    .filter((turn) => typeof turn.content === 'string' && turn.content.trim())
    .filter((turn) => turn.content.trim() !== current)
    .slice(-6)
    .reverse()
    .map((turn) => turn.content.trim().slice(0, 600))

  if (recentContext.length === 0) return current
  return [current, ...recentContext].join('\n')
}
