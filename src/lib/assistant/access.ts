/**
 * Resolves the caller of one chat message into an `AssistantSession`
 * (section 5): who they are, what they may do, the workspace, their browser's
 * timezone and page, and the cookie-bound database client every read tool
 * runs under.
 */

import { createClient } from '@/lib/supabase/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import type { AssistantSession } from './types'

export interface SessionInput {
  /** IANA timezone sent by the browser. */
  timezone: string
  /** Dashboard pathname the command was issued on. */
  pathname: string
}

function isTimezone(value: string): boolean {
  if (!value || value.length > 64) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format(new Date())
    return true
  } catch {
    return false
  }
}

/** Null when signed out, outside the dashboard, or the database is not set up. */
export async function loadAssistantSession(input: SessionInput): Promise<AssistantSession | null> {
  const auth = await getAuthedBusiness()
  if (!auth) return null
  const db = await createClient()
  if (!db) return null

  const {
    data: { user },
  } = await db.auth.getUser()
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>
  const displayName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    user?.email ||
    'Team member'

  return {
    userId: auth.userId,
    businessId: auth.businessId,
    businessName: auth.businessName,
    displayName,
    role: auth.role,
    isOwner: auth.isOwner,
    permissions: auth.permissions,
    timezone: isTimezone(input.timezone) ? input.timezone : 'UTC',
    pathname: input.pathname.startsWith('/admin') ? input.pathname : '/admin',
    db,
  }
}
