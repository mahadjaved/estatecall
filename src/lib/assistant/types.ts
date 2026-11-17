/**
 * Shared types for the in-app assistant's server core.
 *
 * The engine (phase 2) runs a model loop over a small, permission-filtered
 * set of tools; phases 3 and 6 add the change tools, the pending-action
 * tables and the remaining toolboxes. Nothing in this file touches the DOM
 * or the database, so all of it can be tested directly.
 */

import type { z } from 'zod'
import type { FunctionDeclaration } from '@google/generative-ai'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PermissionKey, PermissionSet } from '@/lib/permissions'

/** The 13 toolboxes the model works with, a few at a time (section 5.2). */
export type Toolbox =
  | 'general'
  | 'clients'
  | 'viewings'
  | 'listings'
  | 'whatsapp'
  | 'tickets'
  | 'logs'
  | 'ai_agent'
  | 'flows'
  | 'widget'
  | 'website'
  | 'team'
  | 'settings'

/**
 * What a tool does, fixed per tool and not changeable by the model: `read`
 * runs at once, `client` returns an effect for the browser, `change` and
 * `sensitive` will store a pending action behind a confirmation box (phase 3).
 */
export type ToolKind = 'read' | 'client' | 'change' | 'sensitive'

/** Who may use a tool. Mirrors `requirePermission` / `requireOwner`. */
export type ToolRequirement =
  | { any: true }
  | { permission: PermissionKey | PermissionKey[]; level: 'view' | 'full' }
  | { owner: true }

/**
 * What the server asks the browser to do. The browser applies them after the
 * reply (section 5.4); the model never supplies a raw URL or a free value.
 */
export type ClientEffect =
  | { type: 'preference'; key: PreferenceKey; value: string }
  | { type: 'navigate'; href: string }
  | { type: 'data-changed'; entity: string }
  | { type: 'access-changed' }

/** Display preferences the assistant may set, matching the Settings toggles. */
export type PreferenceKey =
  | 'theme'
  | 'accent'
  | 'font'
  | 'compact_mode'
  | 'dock_navigation'
  | 'sticky_sidebar'
  | 'sidebar_collapsed'

/** The caller, resolved once per request in `access.ts`. */
export interface AssistantSession {
  userId: string
  businessId: string
  businessName: string
  /** The member's display name, falling back to their email. */
  displayName: string
  role: string
  isOwner: boolean
  permissions: PermissionSet
  /** The browser's IANA timezone; the prompt and the tools convert with it. */
  timezone: string
  /** The dashboard page the command was issued on. */
  pathname: string
  /** The cookie-bound database client: RLS applies to every tool read. */
  db: SupabaseClient
}

/** What a tool receives while it runs. */
export interface ToolContext {
  session: AssistantSession
  /** Toolboxes open for this message, in the order they were opened. */
  openToolboxes: Toolbox[]
  /**
   * Toolboxes this user may still open (has tools *and* permission). The
   * `open_toolbox` tool lists and accepts only these; the run layer computes
   * it from the registry, so it never disagrees with what can actually load.
   */
  openableToolboxes: Toolbox[]
  /** Effects collected so far; `client` tools append to it. */
  effects: ClientEffect[]
  /** Fixed per message so a run cannot see the clock move underneath it. */
  now: Date
}

/** What a tool tells the model (and the panel) when it has run. */
export interface ToolResult {
  ok: boolean
  /** One short line: what happened, or why it could not. */
  message: string
  /** Extra structured data for the model, already trimmed (section 6.2.5). */
  data?: Record<string, unknown>
}

export interface AssistantTool<A = unknown> {
  name: string
  toolbox: Toolbox
  description: string
  /** What the model sees. A function so a tool can list only reachable pages. */
  declaration: FunctionDeclaration | ((ctx: ToolContext) => FunctionDeclaration)
  /** Server-side validation of the model's arguments. */
  schema: z.ZodType<A>
  requires: ToolRequirement
  kind: ToolKind
  /** Names -> ids and a before/after preview; change tools only (phase 3). */
  prepare?(ctx: ToolContext, args: A): Promise<unknown>
  run(ctx: ToolContext, args: A): Promise<ToolResult>
}

/** A change the model proposed and the user has not answered yet (phase 3). */
export interface PendingAction {
  id: string
  tool: string
  level: 'change' | 'sensitive'
  preview: Record<string, unknown>
}

/** The reply shape of POST /api/assistant/chat (section 5.3). */
export interface ChatReply {
  reply: string
  effects: ClientEffect[]
  actions: PendingAction[]
  toolboxes: Toolbox[]
}

/** One turn of the transcript, in the shape the panel already stores. */
export interface TranscriptMessage {
  role: 'user' | 'model'
  parts: string
}
