import { DEFAULT_FALLBACK_POLICY, type FlowFallbackPolicy } from './types'

/**
 * Coerce a stored `fallback_policy` JSONB blob into a fully-populated policy.
 *
 * Flows created before a policy field existed (or hand-edited rows) can be
 * missing keys, so every field falls back to the default rather than
 * producing `undefined` comparisons at runtime.
 */
export function resolveFallbackPolicy(
  raw: unknown,
  defaults: FlowFallbackPolicy = DEFAULT_FALLBACK_POLICY
): FlowFallbackPolicy {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>

  const onUnknown = source.on_unknown_reply
  const onExhaust = source.on_exhaust
  const maxReprompts = Number(source.max_reprompts)
  const timeoutHours = Number(source.on_timeout_hours)

  return {
    on_unknown_reply:
      onUnknown === 'reprompt' || onUnknown === 'handoff' || onUnknown === 'end'
        ? onUnknown
        : defaults.on_unknown_reply,
    max_reprompts: Number.isFinite(maxReprompts)
      ? Math.min(Math.max(Math.floor(maxReprompts), 0), 10)
      : defaults.max_reprompts,
    on_timeout_hours: Number.isFinite(timeoutHours)
      ? Math.min(Math.max(timeoutHours, 1), 24 * 30)
      : defaults.on_timeout_hours,
    on_exhaust: onExhaust === 'handoff' || onExhaust === 'end' ? onExhaust : defaults.on_exhaust,
  }
}

export type FallbackAction = 'reprompt' | 'handoff' | 'end'

/**
 * Decide what to do when the customer's reply doesn't match the current node.
 *
 * Reprompt until the budget is spent, then apply `on_exhaust`. A policy of
 * `handoff`/`end` for unknown replies skips reprompting entirely.
 */
export function decideFallback(
  policy: FlowFallbackPolicy,
  repromptCount: number
): { action: FallbackAction; reason: string } {
  if (policy.on_unknown_reply === 'handoff') {
    return { action: 'handoff', reason: 'policy_handoff_on_unknown' }
  }
  if (policy.on_unknown_reply === 'end') {
    return { action: 'end', reason: 'policy_end_on_unknown' }
  }

  if (repromptCount < policy.max_reprompts) {
    return { action: 'reprompt', reason: `reprompt_${repromptCount + 1}_of_${policy.max_reprompts}` }
  }

  return {
    action: policy.on_exhaust === 'end' ? 'end' : 'handoff',
    reason: 'reprompts_exhausted',
  }
}
