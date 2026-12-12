export type WorkKind = 'task' | 'review' | 'inquiry' | 'reply' | 'send' | 'viewing' | 'reschedule'
export const queueFilters = ['all', 'task', 'conversation', 'viewing', 'inquiry'] as const
export type QueueFilter = typeof queueFilters[number]

export interface WorkItem {
  item_key: string
  kind: WorkKind
  title: string
  context: string | null
  reason: string
  priority: number
  work_at: string
  client_id: string | null
  contact_id: string | null
  opportunity_id: string | null
  task_id: string | null
  task_version: number | null
  is_primary: boolean
  task_kind: string | null
  appointment_id: string | null
  can_edit: boolean
  schedule_only: boolean
  pinned: boolean
}

export interface FlowSession {
  id: string
  state: 'active' | 'paused' | 'completed' | 'ended'
  queue_keys: string[]
  current_key: string | null
  completed_keys: string[]
  skipped_keys: string[]
  deferred_keys: string[]
  filter_kind: QueueFilter
  version: number
}

export function localDay(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return { start: start.toISOString(), end: end.toISOString() }
}

export function validDay(start: string, end: string, now = Date.now()) {
  const a = Date.parse(start), b = Date.parse(end)
  return Number.isFinite(a) && Number.isFinite(b) && b - a >= 20 * 3600_000 &&
    b - a <= 28 * 3600_000 && Math.abs(now - b) <= 36 * 3600_000
}

export const queueKinds: Record<Exclude<QueueFilter, 'all'>, WorkKind[]> = {
  task: ['task', 'review'],
  conversation: ['reply', 'send'],
  viewing: ['viewing', 'reschedule'],
  inquiry: ['inquiry'],
}

export function workHref(item: WorkItem, flow?: string) {
  const context: Record<string, string> = flow ? { flow } : {}
  if (item.contact_id) return '/admin/whatsapp?' + new URLSearchParams({ contact: item.contact_id, ...context })
  if (item.appointment_id) {
    if (item.kind === 'reschedule' && !item.schedule_only) return '/admin/appointments?' + new URLSearchParams({
      request: item.item_key.slice('reschedule:'.length), ...context,
    })
    return (item.schedule_only ? '/admin/calendar?' : '/admin/appointments?') + new URLSearchParams({ id: item.appointment_id, ...context })
  }
  if (item.client_id) return '/admin/leads?' + new URLSearchParams({
    client: item.client_id, ...(item.opportunity_id ? { opportunity: item.opportunity_id } : {}), ...context,
  })
  return null
}
