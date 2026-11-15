'use client'

import * as React from 'react'
import { PeakChart } from './peak-chart'

interface Point {
  label: string
  value: number
}

export interface CrmPeakChartProps {
  points: Point[]
  title: string
  caption: string
  updatedText: string
  value: number
  valueLabel: string
  /** Target chart height in px (serves as min-height when fillHeight is true). Defaults to 300. */
  height?: number
  /** Stretch chart vertically to fill remaining flex space in its parent container. */
  fillHeight?: boolean
  /** Render the expandable "View chart data" disclosure beneath the chart.
      When false, the table remains available to assistive technologies via sr-only. */
  collapsibleData?: boolean
  className?: string
}

/** Responsive, accessible adapter for the CRM's chart data and appearance. */
export function CrmPeakChart({
  points,
  title,
  caption,
  updatedText,
  value,
  valueLabel,
  height = 300,
  fillHeight = false,
  collapsibleData = true,
  className,
}: CrmPeakChartProps) {
  const viewportRef = React.useRef<HTMLDivElement>(null)
  const colorProbe = React.useRef<HTMLSpanElement>(null)
  const [dims, setDims] = React.useState<{ width: number; height: number }>({ width: 0, height })
  const [accent, setAccent] = React.useState('#4f8ef7')

  React.useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const update = () => {
      const nextW = Math.floor(element.clientWidth)
      const nextH = fillHeight ? Math.max(height, Math.floor(element.clientHeight)) : height
      setDims((prev) => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [height, fillHeight])

  React.useEffect(() => {
    const update = () => {
      if (colorProbe.current) setAccent(getComputedStyle(colorProbe.current).color)
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
    window.addEventListener('estatecall:accent-preference', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('estatecall:accent-preference', update)
    }
  }, [])

  const maxValue = React.useMemo(
    () => points.reduce((max, point) => (point.value > max ? point.value : max), 0),
    [points]
  )

  const dataTable = (
    <table className="w-full border-collapse text-left text-xs">
      <caption className="sr-only">{title}</caption>
      <thead className="sticky top-0 z-10 border-b border-border/80 bg-muted/60 backdrop-blur-sm">
        <tr>
          <th scope="col" className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {caption}
          </th>
          <th scope="col" className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {valueLabel}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border/50">
        {points.map((point, index) => {
          const pct = maxValue > 0 ? Math.round((point.value / maxValue) * 100) : 0
          const isPeak = maxValue > 0 && point.value === maxValue
          const rowLabelClass = [
            'px-4 py-2 font-medium',
            isPeak ? 'font-semibold text-foreground' : 'text-foreground/90',
          ].join(' ')
          const rowValueClass = [
            'px-4 py-2 text-right tabular-nums',
            isPeak ? 'font-semibold text-primary' : point.value > 0 ? 'font-semibold text-foreground' : 'text-muted-foreground',
          ].join(' ')
          return (
            <tr
              key={`${point.label}-${index}`}
              className="transition-colors hover:bg-muted/40"
              style={
                pct > 0
                  ? {
                      backgroundImage: `linear-gradient(to right, hsl(var(--primary) / ${isPeak ? '0.11' : '0.06'}) ${pct}%, transparent ${pct}%)`,
                    }
                  : undefined
              }
            >
              <th scope="row" className={rowLabelClass}>{point.label}</th>
              <td className={rowValueClass}>{point.value.toLocaleString()}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  const rootClass = ['w-full min-w-0', fillHeight ? 'flex flex-col' : '', className || '']
    .filter(Boolean)
    .join(' ')

  return (
    <div className={rootClass}>
      <span ref={colorProbe} aria-hidden="true" className="hidden text-primary" />
      <div
        ref={viewportRef}
        aria-hidden="true"
        className={fillHeight ? 'relative w-full flex-1' : 'relative w-full'}
        style={{ minHeight: height, height: fillHeight ? undefined : height }}
      >
        {dims.width > 0 && (
          <div className="absolute inset-0">
            <PeakChart
              width={dims.width}
              height={dims.height}
              borderRadius={20}
              halo={false}
              data={points.map((point) => point.value)}
              labels={points.map((point) => point.label)}
              value={value}
              valueSuffix=""
              title={title}
              caption={caption}
              updatedText={updatedText}
              trend="none"
              periods={[]}
              font="inherit"
              accent={accent}
              formatValue={(v) => `${v.toLocaleString()} ${valueLabel}`}
            />
          </div>
        )}
      </div>

      {collapsibleData ? (
        <details className="group/chart-data mt-3 text-xs text-muted-foreground">
          <summary className="inline-flex cursor-pointer select-none list-none items-center gap-1.5 rounded-full border border-border/70 bg-card/80 px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:border-border hover:bg-muted/60 hover:text-foreground [&::-webkit-details-marker]:hidden after:ml-0.5 after:inline-block after:text-[10px] after:leading-none after:content-['▾'] after:transition-transform after:duration-200 group-open/chart-data:border-border group-open/chart-data:bg-muted/50 group-open/chart-data:text-foreground group-open/chart-data:after:rotate-180">
            View chart data
          </summary>
          <div className="mt-2.5 overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm">
            <div className="max-h-56 overflow-y-auto">
              {dataTable}
            </div>
          </div>
        </details>
      ) : (
        <div className="sr-only">{dataTable}</div>
      )}
    </div>
  )
}
