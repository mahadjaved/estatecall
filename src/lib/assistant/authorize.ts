/**
 * The engine's copy of the route guards (section 6.3: "the owner passes every
 * check"). It is deliberately the same rule set as `requirePermission` /
 * `requireOwner` — the permissions test asserts the two agree, so a change to
 * one without the other fails the suite.
 */

import { hasPermission } from '@/lib/permissions'
import type { AssistantSession, ToolRequirement } from './types'

/** Does this requirement hold for the caller? The owner passes everything. */
export function requirementSatisfied(
  requirement: ToolRequirement,
  session: Pick<AssistantSession, 'isOwner' | 'permissions'>
): boolean {
  if (session.isOwner) return true
  if ('any' in requirement) return true
  if ('owner' in requirement) return false
  const keys = Array.isArray(requirement.permission)
    ? requirement.permission
    : [requirement.permission]
  return keys.some((key) => hasPermission(session.permissions, key, requirement.level))
}

/** Is the caller allowed to run this tool at all? (Per-tool, not per-run.) */
export function authorize(
  tool: { requires: ToolRequirement },
  session: Pick<AssistantSession, 'isOwner' | 'permissions'>
): boolean {
  return requirementSatisfied(tool.requires, session)
}

/**
 * The same message shape `requirePermission` returns in its 403 body, so a
 * refusal reads exactly like a guarded route would (section 6.4: "says which
 * permission is missing").
 */
export function refusalFor(
  requirement: ToolRequirement,
  session: Pick<AssistantSession, 'isOwner' | 'permissions'>
): { message: string } {
  if ('owner' in requirement) {
    return { message: 'This needs the owner account.' }
  }
  if ('any' in requirement) return { message: 'You do not have access.' }
  const keys = Array.isArray(requirement.permission)
    ? requirement.permission
    : [requirement.permission]
  return {
    message: `Missing permission: ${keys.join(' or ')} (${requirement.level === 'full' ? 'full' : 'view'}).`,
  }
}
