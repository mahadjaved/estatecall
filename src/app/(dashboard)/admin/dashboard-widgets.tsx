'use client'

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { ArrowUpRight, Building2, CalendarDays, CalendarClock, KeyRound, MessageCircle, Users } from 'lucide-react'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { OPEN_STAGES, WAIT_BANDS, WIDGETS, type Handoff, type HandoffPage, type Viewing, type WidgetData, type WidgetKey, type WidgetsResponse } from '@/lib/dashboard/widgets'
import { cn } from '@/lib/utils'
import styles from './dashboard-widgets.module.css'

const TITLES = {
  handoffs: 'Awaiting agent reply',
  viewings: 'Next viewings',
  pipeline: 'Buyer pipeline',
  inventory: 'Available inventory',
}

const ICONS = { handoffs: MessageCircle, viewings: CalendarDays, pipeline: Users, inventory: Building2 }
const dateTime = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const time = (value: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value))
const number = (value: number) => value.toLocaleString()
const plural = (value: number, singular: string, multiple = singular + 's') => value === 1 ? singular : multiple

const linkClass = 'inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium text-foreground/80 underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const buttonLink = cn(linkClass, 'text-left')

function url(path: string, params: Record<string, string>) {
  return path + '?' + new URLSearchParams(params).toString()
}

function endpoint(params: Record<string, string> = {}) {
  return url('/api/dashboard/widgets', {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    ...params,
  })
}

function duration(start: string, end: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(end) - Date.parse(start)) / 60_000))
  const hours = Math.floor(minutes / 60)
  if (hours) return hours + 'h ' + (minutes % 60) + 'm'
  return minutes === 0 ? '<1 min' : minutes + ' min'
}

function Headline({ children }: { children: ReactNode }) {
  return <p className="text-xl font-semibold leading-tight tracking-tight tabular-nums sm:text-2xl">{children}</p>
}

function SpotlightCard({ children }: { children: ReactNode }) {
  function trackPointer(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch') return
    const card = event.currentTarget
    const bounds = card.getBoundingClientRect()
    card.style.setProperty('--spot-x', (event.clientX - bounds.left) + 'px')
    card.style.setProperty('--spot-y', (event.clientY - bounds.top) + 'px')
    card.dataset.spotlight = 'on'
  }

  return (
    <Card
      className={styles.card}
      onPointerEnter={trackPointer}
      onPointerMove={trackPointer}
      onPointerLeave={(event) => { delete event.currentTarget.dataset.spotlight }}
    >
      <div className="relative flex h-full min-w-0 flex-col gap-3 p-4 sm:p-5">{children}</div>
    </Card>
  )
}

function WidgetLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <DashboardLink href={href} className={linkClass}>
      {children}<ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
    </DashboardLink>
  )
}

function ContactRows({ rows, asOf }: { rows: Handoff[]; asOf: string }) {
  return (
    <ul className="divide-y">
      {rows.map((row) => (
        <li key={row.id}>
          <DashboardLink href={url('/admin/whatsapp', { contact: row.id })} className="flex min-h-11 items-center justify-between gap-3 rounded-sm py-1.5 text-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="min-w-0">
              <span className="block break-words font-medium">{row.name}</span>
              <span className="block text-xs text-muted-foreground">{row.agent}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">{duration(row.assignedAt, asOf)}</span>
          </DashboardLink>
        </li>
      ))}
    </ul>
  )
}

type QueueBand = 'all' | '0' | '1' | '2'
const PAGE_SIZE = 20

function WaitQueue({ band, scope }: { band: QueueBand; scope: WidgetsResponse['scope'] }) {
  const [page, setPage] = useState(0)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ page: number; retry: number; data?: HandoffPage & { asOf: string } }>()
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(endpoint({ handoffs: band, offset: String(page * PAGE_SIZE) }), { signal: controller.signal })
        if (!response.ok) throw new Error('Queue unavailable')
        const data = await response.json()
        if (data.scope.businessId !== scope.businessId || data.scope.userId !== scope.userId || data.scope.isOwner !== scope.isOwner) {
          throw new Error('Workspace changed')
        }
        if (!controller.signal.aborted) setResult({ page, retry, data })
      } catch {
        if (!controller.signal.aborted) setResult({ page, retry })
      }
    }
    void load()
    return () => controller.abort()
  }, [band, page, retry, scope.businessId, scope.userId, scope.isOwner])

  const current = result?.page === page && result.retry === retry ? result : undefined
  const data = current?.data
  if (!current) return <Skeleton className="mt-5 h-28" aria-label="Loading conversations" />
  if (!data) return <Button variant="outline" className="mt-5" onClick={() => setRetry(retry + 1)}>Retry loading conversations</Button>
  return (
    <div className="mt-5 space-y-4">
      {data.rows.length ? <ContactRows rows={data.rows} asOf={data.asOf} /> : <p className="text-sm text-muted-foreground">No conversations on this page.</p>}
      {(page > 0 || data.count > PAGE_SIZE) && (
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-xs text-muted-foreground">Page {page + 1}</span>
          <Button variant="outline" disabled={(page + 1) * PAGE_SIZE >= data.count} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  )
}

function Handoffs({ data, asOf, scope }: { data: WidgetData['handoffs']; asOf: string; scope: WidgetsResponse['scope'] }) {
  const [band, setBand] = useState<QueueBand | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const total = data.bands.reduce((sum, count) => sum + count, 0)
  const open = (event: MouseEvent<HTMLButtonElement>, value: QueueBand) => {
    trigger.current = event.currentTarget
    setBand(value)
  }

  if (!total) return (
    <>
      <div className={styles.empty}><Headline>No chats waiting</Headline></div>
      <WidgetLink href="/admin/whatsapp">Open WhatsApp</WidgetLink>
    </>
  )

  return (
    <>
      <Headline>
        {number(total)} waiting{data.rows[0] && ' · longest ' + duration(data.rows[0].assignedAt, asOf)}
      </Headline>
      <div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          {data.bands.map((count, index) => <span key={index} style={{ width: 100 * count / total + '%' }} className={styles['band' + index]} />)}
        </div>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {WAIT_BANDS.map((label, index) => (
            <button key={label} type="button" disabled={!data.bands[index]} onClick={(event) => open(event, String(index) as QueueBand)} className="min-h-11 rounded-sm text-left text-xs text-muted-foreground enabled:hover:text-foreground enabled:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="block text-sm font-semibold tabular-nums text-foreground">{number(data.bands[index])}</span>
              {label}
            </button>
          ))}
        </div>
      </div>
      <ContactRows rows={data.rows} asOf={asOf} />
      <button type="button" className={buttonLink} onClick={(event) => open(event, 'all')}>View all {number(total)}<ArrowUpRight className="size-3.5" aria-hidden="true" /></button>
      <Sheet open={band !== null} onOpenChange={(open) => { if (!open) setBand(null) }}>
        <SheetContent className="overflow-y-auto" onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus() }}>
          <SheetHeader>
            <SheetTitle>Awaiting agent reply</SheetTitle>
            <SheetDescription>{band === null || band === 'all' ? 'Longest waits first' : WAIT_BANDS[Number(band)] + ' since handoff'}</SheetDescription>
          </SheetHeader>
          {band !== null && <WaitQueue key={band} band={band} scope={scope} />}
        </SheetContent>
      </Sheet>
    </>
  )
}

function ViewingRow({ viewing }: { viewing: Viewing }) {
  return (
    <li className="relative border-l pl-4">
      <span aria-hidden="true" className={cn('absolute -left-1 top-5 size-2 rounded-full border border-muted-foreground bg-background', viewing.status === 'confirmed' && 'bg-muted-foreground', viewing.hasChange && styles.changeDot)} />
      <DashboardLink href={url('/admin/appointments', { id: viewing.id })} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-sm py-1.5 text-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <time dateTime={viewing.scheduledAt} className="min-w-[4.5rem] font-semibold tabular-nums">{time(viewing.scheduledAt)}</time>
        <span className="min-w-0 flex-1 break-words">
          <span className="block font-medium">{viewing.name}</span>
          <span className="block text-xs text-muted-foreground">{viewing.agent}</span>
        </span>
        <span className={cn('inline-flex items-center gap-1 text-xs text-muted-foreground', viewing.hasChange && styles.changeLabel)}>
          {viewing.hasChange && <CalendarClock className="size-3.5" aria-hidden="true" />}
          {viewing.hasChange ? 'Change requested' : viewing.status === 'confirmed' ? 'Confirmed' : 'Scheduled'}
        </span>
      </DashboardLink>
    </li>
  )
}

function Viewings({ data, asOf }: { data: WidgetData['viewings']; asOf: string }) {
  const first = data.rows[0]
  const params = { from: asOf, to: data.end }
  if (!first) return (
    <>
      <div className={styles.empty}>
        <Headline>No more viewings today</Headline>
        {data.next && <WidgetLink href={url('/admin/appointments', { id: data.next.id })}>Next viewing {dateTime(data.next.scheduledAt)}</WidgetLink>}
      </div>
      <WidgetLink href="/admin/appointments">Open viewings</WidgetLink>
    </>
  )

  return (
    <>
      <Headline>{time(first.scheduledAt)} · in {duration(asOf, first.scheduledAt)}</Headline>
      {data.changes > 0 && <WidgetLink href={url('/admin/appointments', { ...params, changes: '1' }) + '#pending-reschedules'}>
        {number(data.changes)} {plural(data.changes, 'viewing')} with a change request
      </WidgetLink>}
      <ol className="ml-1">
        {data.rows.map((viewing) => <ViewingRow key={viewing.id} viewing={viewing} />)}
      </ol>
      <WidgetLink href={url('/admin/appointments', params)}>View today’s {number(data.count)} remaining</WidgetLink>
    </>
  )
}

function Pipeline({ data, isOwner }: { data: WidgetData['pipeline']; isOwner: boolean }) {
  const rows = OPEN_STAGES.map((stage) => data.rows.find((row) => row.stage === stage) ?? { stage, assigned: 0, unassigned: 0 })
  const total = rows.reduce((sum, row) => sum + row.assigned + row.unassigned, 0)
  const unassigned = rows.reduce((sum, row) => sum + row.unassigned, 0)
  const qualified = rows[0]
  const max = Math.max(1, ...rows.map((row) => row.assigned + row.unassigned))
  const headline = !total ? 'No open leads'
    : !isOwner ? number(total) + ' open ' + plural(total, 'lead') + ' assigned to you'
      : qualified.unassigned ? number(qualified.unassigned) + ' of ' + number(qualified.assigned + qualified.unassigned) + ' qualified unassigned'
        : unassigned ? number(unassigned) + ' open ' + plural(unassigned, 'lead') + ' unassigned'
          : 'All ' + number(total) + ' open leads assigned'
  const pipelineUrl = (status: string, assignment = isOwner ? '' : 'mine') => url('/admin/leads', { status, assignment })
  return (
    <>
      <Headline>
        {unassigned > 0
          ? <DashboardLink className={cn(linkClass, 'text-xl font-semibold leading-tight text-foreground sm:text-2xl')} href={pipelineUrl(qualified.unassigned ? 'qualified' : 'open', 'unassigned')}>{headline}</DashboardLink>
          : headline}
      </Headline>
      {total > 0 ? <ul className="divide-y divide-border/60">
        {rows.filter((row) => row.assigned + row.unassigned > 0).map(({ stage, assigned, unassigned }) => {
          const total = assigned + unassigned
          return (
            <li key={stage} className="grid grid-cols-[4.75rem_minmax(1.5rem,1fr)_auto] items-center gap-x-3 text-sm">
              <DashboardLink className={cn(linkClass, 'capitalize')} href={pipelineUrl(stage)}>{stage}<span className="sr-only"> leads</span></DashboardLink>
              <div className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span className={styles.assigned} style={{ width: 100 * assigned / max + '%' }} />
                <span className={styles.unassigned} style={{ width: 100 * unassigned / max + '%' }} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-x-2 text-right tabular-nums">
                <span>{number(total)}<span className="sr-only"> total</span></span>
                {isOwner && (unassigned > 0
                  ? <DashboardLink className={cn(linkClass, styles.changeLabel, 'text-xs')} href={pipelineUrl(stage, 'unassigned')}>{number(unassigned)} unassigned<span className="sr-only"> {stage}</span></DashboardLink>
                  : null)}
              </div>
            </li>
          )
        })}
      </ul> : null}
      <WidgetLink href={total ? pipelineUrl('open') : '/admin/leads'}>{total ? 'View open leads' : 'Open clients'}</WidgetLink>
    </>
  )
}

const INVENTORY_LABELS = { for_sale: 'For sale', for_rent: 'For rent', other: 'Other type' }

function Inventory({ data, isOwner }: { data: WidgetData['inventory']; isOwner: boolean }) {
  const rows = (['for_sale', 'for_rent', 'other'] as const).flatMap((type) => data.rows.filter((row) => row.type === type))
  const rowTotal = (row: WidgetData['inventory']['rows'][number]) => row.published + row.unpublished + row.unknown
  const total = rows.reduce((sum, row) => sum + rowTotal(row), 0)
  const unpublished = rows.reduce((sum, row) => sum + row.unpublished, 0)
  const unknown = rows.reduce((sum, row) => sum + row.unknown, 0)
  const listingsUrl = (type = '', published = '') => url('/admin/listings', { status: 'available', type, published, assignment: isOwner ? '' : 'mine' })

  if (!total) return (
    <>
      <div className={styles.empty}><Headline>No available listings</Headline></div>
      <WidgetLink href="/admin/listings">Open listings</WidgetLink>
    </>
  )

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Headline>{number(total)} {isOwner ? 'available' : 'assigned to you'}</Headline>
        {!unpublished && !unknown && <span className={styles.status}>All published</span>}
        {unpublished > 0 && (
          <DashboardLink href={listingsUrl('', 'false')} className={cn(linkClass, styles.attention)}>
            {number(unpublished)} unpublished <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </DashboardLink>
        )}
        {unknown > 0 && <span className="text-sm text-muted-foreground">{number(unknown)} with unknown status</span>}
      </div>
      <ul className={styles.inventory}>
        {rows.map((row) => {
          const Icon = row.type === 'for_rent' ? KeyRound : Building2
          return (
            <li key={row.type} className="flex flex-wrap items-center justify-between gap-x-3 px-3">
              <DashboardLink href={listingsUrl(row.type)} className={cn(linkClass, 'min-w-0')}>
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {INVENTORY_LABELS[row.type]}
                <span className="pl-1 font-semibold tabular-nums text-foreground">{number(rowTotal(row))}</span>
              </DashboardLink>
              {row.unpublished > 0
                ? <DashboardLink href={listingsUrl(row.type, 'false')} className={cn(linkClass, styles.attention, 'text-xs')}>
                  {number(row.unpublished)} unpublished<span className="sr-only"> {INVENTORY_LABELS[row.type].toLowerCase()}</span>
                </DashboardLink>
                : row.unknown > 0 && <span className="text-xs tabular-nums text-muted-foreground">{number(row.unknown)} unknown</span>}
            </li>
          )
        })}
      </ul>
      <WidgetLink href={listingsUrl()}>Review listings</WidgetLink>
    </>
  )
}

function WidgetGrid({ keys, render }: { keys: readonly WidgetKey[]; render: (key: WidgetKey) => ReactNode }) {
  if (!keys.length) return null
  return (
    <section aria-label="Dashboard activity" className={styles.container}>
      <div className={styles.grid}>
        {keys.map((key) => {
          const Icon = ICONS[key]
          return (
            <SpotlightCard key={key}>
              <h2 className="flex items-center gap-2.5 text-sm font-medium text-muted-foreground">
                <span className={styles.icon}><Icon className="size-4" aria-hidden="true" /></span>
                {TITLES[key]}
              </h2>
              {render(key)}
            </SpotlightCard>
          )
        })}
      </div>
    </section>
  )
}

function WidgetSkeleton() {
  return <div aria-label="Loading widget" className="space-y-3"><Skeleton className="h-7 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-28 w-full" /></div>
}

function WorkspaceWidgets({ businessId, userId, isOwner, keys }: WidgetsResponse['scope'] & { keys: readonly WidgetKey[] }) {
  const [result, setResult] = useState<{
    response?: WidgetsResponse
    panelTimes: Partial<Record<WidgetKey, string>>
    stale: readonly WidgetKey[]
  }>({ panelTimes: {}, stale: [] })
  const { response, panelTimes, stale } = result
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let active = true
    let pending: AbortController | undefined

    async function load() {
      if (document.visibilityState !== 'visible' || pending) return
      const controller = new AbortController()
      pending = controller
      try {
        const response = await fetch(endpoint(), { signal: controller.signal })
        if (response.status === 401 || response.status === 403) {
          if (active) {
            setResult({ panelTimes: {}, stale: WIDGETS })
          }
          return
        }
        if (!response.ok) throw new Error('Widgets unavailable')
        const next: WidgetsResponse = await response.json()
        if (!active) return
        if (next.scope.businessId !== businessId || next.scope.userId !== userId || next.scope.isOwner !== isOwner) {
          setResult({ panelTimes: {}, stale: WIDGETS })
          return
        }
        setResult((previous) => {
          const panels = { ...next.panels }
          const panelTimes: Partial<Record<WidgetKey, string>> = {}
          const stale: WidgetKey[] = []
          for (const key of WIDGETS) {
            const panel = next.panels[key]
            if (!panel) continue
            if ('data' in panel) {
              panelTimes[key] = next.asOf
              continue
            }

            const retained = previous.response?.panels[key]
            if (retained && 'data' in retained) {
              // The server still grants this panel. Keep its own snapshot time.
              Object.assign(panels, { [key]: retained })
              panelTimes[key] = previous.panelTimes[key]
              stale.push(key)
            }
          }
          return { response: { ...next, panels }, panelTimes, stale }
        })
      } catch {
        if (active) setResult((previous) => ({ ...previous, stale: WIDGETS }))
      } finally {
        pending = undefined
      }
    }

    void load()
    const timer = window.setInterval(load, 60_000)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)

    let midnightTimer: number
    function refreshAtMidnight() {
      const midnight = new Date()
      midnight.setHours(24, 0, 0, 0)
      midnightTimer = window.setTimeout(() => {
        void load()
        refreshAtMidnight()
      }, midnight.getTime() - Date.now())
    }
    refreshAtMidnight()

    return () => {
      active = false
      pending?.abort()
      window.clearInterval(timer)
      window.clearTimeout(midnightTimer)
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [businessId, userId, isOwner, refresh])

  const retry = () => setRefresh((value) => value + 1)
  return (
    <WidgetGrid keys={response ? keys.filter((key) => response.panels[key]) : keys} render={(key) => {
      const panel = response?.panels[key]
      if (!panel || 'error' in panel) {
        if (!response && !stale.includes(key)) return <WidgetSkeleton />
        return <div className="space-y-2" role="status"><p className="text-sm text-muted-foreground">Couldn’t load this widget.</p><Button variant="outline" onClick={retry}>Retry</Button></div>
      }
      if (!response) return null
      const { panels, scope } = response
      const asOf = panelTimes[key] ?? response.asOf
      return (
        <>
          {stale.includes(key) && <p className="text-xs text-muted-foreground">Last updated {dateTime(asOf)}. <button className={buttonLink} type="button" onClick={retry}>Retry</button></p>}
          {key === 'handoffs' && panels.handoffs && 'data' in panels.handoffs && <Handoffs data={panels.handoffs.data} asOf={asOf} scope={scope} />}
          {key === 'viewings' && panels.viewings && 'data' in panels.viewings && <Viewings data={panels.viewings.data} asOf={asOf} />}
          {key === 'pipeline' && panels.pipeline && 'data' in panels.pipeline && <Pipeline data={panels.pipeline.data} isOwner={isOwner} />}
          {key === 'inventory' && panels.inventory && 'data' in panels.inventory && <Inventory data={panels.inventory.data} isOwner={isOwner} />}
        </>
      )
    }} />
  )
}

export function DashboardWidgets() {
  const { loading, businessId, userId, isOwner, can } = useBusinessAccess()
  if (loading) return <WidgetGrid keys={WIDGETS} render={() => <WidgetSkeleton />} />
  if (!businessId || !userId || !can('overview')) return null
  const keys = WIDGETS.filter((key) => {
    if (key === 'handoffs') return can('whatsapp') && can('sales_agents')
    if (key === 'pipeline') return can('clients')
    return can(key === 'inventory' ? 'listings' : 'viewings')
  })
  if (!keys.length) return null
  return <WorkspaceWidgets key={[businessId, userId, isOwner, ...keys].join(':')} businessId={businessId} userId={userId} isOwner={isOwner} keys={keys} />
}
