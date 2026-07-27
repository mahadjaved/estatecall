/**
 * Fallback-policy resolver.
 *
 * Ported verbatim in behaviour from wacrm's `src/lib/flows/fallback.ts`.
 *
 * Pure logic deciding what the engine does when a customer reply
 * doesn't match any option on the current suspending node. Kept out of
 * `engine.ts` so it is unit-testable with no Supabase or Meta mock.
 *
 * The policy lives on `flows.fallback_policy` (JSONB) and is loaded
 * with the run; `resolveFallbackPolicy` fills defaults so an older row
 * or a hand-edited partial blob can't crash the runner.
 */

import { DEFAULT_FALLBACK_POLICY, type FlowFallbackPolicy } from './types'

export type FallbackAction =
  /** Re-send the same prompt and wait again. */
  | { type: 'reprompt' }
  /** End the run as handed_off and flip the conversation to pending. */
  | { type: 'handoff' }
  /** End the run as completed. */
  | { type: 'end' }
  /** Do nothing — the message wasn't for us. */
  | { type: 'ignore' }

/**
 * Merge a partial / null fallback_policy from the DB with the
 * defaults. The column defaults the whole JSONB to the right shape,
 * but rows authored before that default landed, or manually edited to
 * a subset, would otherwise reach the runner malformed.
 */
export function resolveFallbackPolicy(raw: unknown): FlowFallbackPolicy {
  if (!raw || typeof raw !== 'object') return DEFAULT_FALLBACK_POLICY
  const r = raw as Partial<FlowFallbackPolicy>
  return {
    on_unknown_reply:
      r.on_unknown_reply === 'handoff' ||
      r.on_unknown_reply === 'ignore' ||
      r.on_unknown_reply === 'reprompt'
        ? r.on_unknown_reply
        : DEFAULT_FALLBACK_POLICY.on_unknown_reply,
    max_reprompts:
      typeof r.max_reprompts === 'number' && r.max_reprompts >= 0
        ? Math.floor(r.max_reprompts)
        : DEFAULT_FALLBACK_POLICY.max_reprompts,
    on_timeout_hours:
      typeof r.on_timeout_hours === 'number' && r.on_timeout_hours > 0
        ? r.on_timeout_hours
        : DEFAULT_FALLBACK_POLICY.on_timeout_hours,
    on_exhaust:
      r.on_exhaust === 'handoff' || r.on_exhaust === 'end'
        ? r.on_exhaust
        : DEFAULT_FALLBACK_POLICY.on_exhaust,
  }
}

/**
 * Decide the action when the reply doesn't match the current node. The
 * engine increments `reprompt_count`, persists it, then calls this
 * with the NEW count.
 *
 *  - `ignore`   → always ignore; the flow keeps waiting and the AI
 *                 auto-reply gets a shot at the message instead.
 *  - `handoff`  → escalate immediately, no retries.
 *  - `reprompt` → re-send the prompt up to `max_reprompts` times, then
 *                 apply `on_exhaust`.
 */
export function decideFallback(args: {
  policy: FlowFallbackPolicy
  /** Reprompt count AFTER incrementing, so 1 = first reprompt. */
  reprompt_count: number
}): FallbackAction {
  const { policy, reprompt_count } = args

  if (policy.on_unknown_reply === 'ignore') return { type: 'ignore' }
  if (policy.on_unknown_reply === 'handoff') return { type: 'handoff' }

  if (reprompt_count <= policy.max_reprompts) return { type: 'reprompt' }

  return policy.on_exhaust === 'end' ? { type: 'end' } : { type: 'handoff' }
}
