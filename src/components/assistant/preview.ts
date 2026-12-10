/**
 * Phase 1 leftovers.
 *
 * The engine landed in phase 2 (docs/personal-assistant-plan.md, section 14),
 * so replies are real. What remains here are the sample people behind the
 * Settings tab's switches, which become the real roster via
 * /api/assistant/settings in phase 3 — delete this file with the pending
 * notice once that has landed.
 */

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
