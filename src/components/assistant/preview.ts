/**
 * Phase 1 placeholders.
 *
 * The shell ships before the engine (docs/personal-assistant-plan.md, section
 * 14), so nothing can answer a command or list the real team yet. Everything
 * in this file is a stand-in, and the panel says so on screen. Phase 2 replaces
 * the reply with /api/assistant/chat and phase 3 replaces the people with
 * /api/assistant/settings; delete this file once both have landed.
 */

/** Long enough to show the "Thinking…" state, short enough not to drag. */
export const PREVIEW_REPLY_DELAY_MS = 1100

export function previewReply(command: string): string {
  const quoted = command.length > 80 ? `${command.slice(0, 77)}…` : command
  return `This is a preview, so nothing was changed. Once I'm connected, I'll handle “${quoted}” from here.`
}

export interface PreviewMember {
  id: string
  name: string
  email: string
}

export const PREVIEW_MEMBERS: PreviewMember[] = [
  { id: 'sample-1', name: 'Ayesha Khan', email: 'ayesha@example.com' },
  { id: 'sample-2', name: 'Bilal Ahmed', email: 'bilal@example.com' },
  { id: 'sample-3', name: 'Sara Malik', email: 'sara@example.com' },
  { id: 'sample-4', name: 'Omar Farooq', email: 'omar@example.com' },
]
