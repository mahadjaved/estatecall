'use client'

import * as React from 'react'
import { PeakChart } from './peak-chart'

interface Point { label: string; value: number }

/** Responsive, accessible adapter for the CRM's chart data and appearance. */
export function CrmPeakChart({ points, title, caption, updatedText, value, valueLabel }: {
  points: Point[]
  title: string
  caption: string
  updatedText: string
  value: number
  valueLabel: string
}) {
  const container = React.useRef<HTMLDivElement>(null)
  const colorProbe = React.useRef<HTMLSpanElement>(null)
  const [width, setWidth] = React.useState(0)
  const [accent, setAccent] = React.useState('#4f8ef7')

  React.useEffect(() => {
    const element = container.current
    if (!element) return
    const update = () => setWidth(Math.min(360, Math.floor(element.clientWidth)))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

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

  return (
    <div ref={container} className="w-full min-w-0">
      <span ref={colorProbe} aria-hidden="true" className="hidden text-primary" />
      <div aria-hidden="true" className="flex justify-center overflow-hidden">
        {width > 0 && (
          <PeakChart
            width={width}
            data={points.map(point => point.value)}
            labels={points.map(point => point.label)}
            value={value}
            valueSuffix=""
            title={title}
            caption={caption}
            updatedText={updatedText}
            trend="none"
            periods={[]}
            font="inherit"
            accent={accent}
            formatValue={v => `${v.toLocaleString()} ${valueLabel}`}
          />
        )}
      </div>
      <details className="mt-3 text-sm text-muted-foreground">
        <summary className="cursor-pointer hover:text-foreground">View chart data</summary>
        <div className="mt-2 max-h-48 overflow-auto">
          <table className="w-full text-left">
            <caption className="sr-only">{title}</caption>
            <thead><tr><th scope="col" className="py-1 font-medium">{caption}</th><th scope="col" className="py-1 text-right font-medium">{valueLabel}</th></tr></thead>
            <tbody>{points.map((point, index) => <tr key={`${point.label}-${index}`}><th scope="row" className="py-1 font-normal">{point.label}</th><td className="py-1 text-right tabular-nums">{point.value.toLocaleString()}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
