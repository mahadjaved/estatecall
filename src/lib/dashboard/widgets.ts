export const WIDGETS = ['handoffs', 'viewings', 'pipeline', 'inventory'] as const
export type WidgetKey = (typeof WIDGETS)[number]

export const WAIT_BANDS = ['Under 15 min', '15–29 min', '30+ min'] as const
export const OPEN_STAGES = ['qualified', 'contacted', 'active', 'new'] as const
export const LIVE_VIEWING_STATUSES = ['scheduled', 'confirmed'] as const

export interface Handoff {
  id: string
  name: string
  agent: string
  assignedAt: string
}

export interface HandoffPage {
  rows: Handoff[]
  count: number
}

export interface Viewing {
  id: string
  name: string
  agent: string
  scheduledAt: string
  status: 'scheduled' | 'confirmed'
  hasChange: boolean
}

export interface WidgetData {
  handoffs: {
    bands: [number, number, number]
    rows: Handoff[]
  }
  viewings: {
    rows: Viewing[]
    count: number
    changes: number
    next: Viewing | null
    end: string
  }
  pipeline: {
    rows: { stage: (typeof OPEN_STAGES)[number]; assigned: number; unassigned: number }[]
  }
  inventory: {
    rows: { type: 'for_sale' | 'for_rent' | 'other'; published: number; unpublished: number; unknown: number }[]
  }
}

export interface WidgetsResponse {
  scope: { businessId: string; userId: string; isOwner: boolean }
  asOf: string
  panels: { [K in WidgetKey]?: { data: WidgetData[K] } | { error: true } }
}

const HOUR = 3_600_000

// Locate the next local date using Intl's time-zone rules, including short and
// long DST days. All comparisons use the full calendar date.
export function nextLocalDay(now: Date, formatter: Intl.DateTimeFormat) {
  const originalDate = formatter.format(now)
  let low = now.getTime()
  let high = low + 36 * HOUR
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (formatter.format(middle) === originalDate) low = middle
    else high = middle
  }
  return new Date(high)
}

export function viewingRange(params: Pick<URLSearchParams, 'get'>) {
  const from = Date.parse(params.get('from') || '')
  const to = Date.parse(params.get('to') || '')
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 36 * HOUR) return null
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString() }
}
