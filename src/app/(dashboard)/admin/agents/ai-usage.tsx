'use client'

import { useCallback, useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Activity, AlertTriangle, Clock, Coins, Loader2, MessageSquare } from 'lucide-react'
import { CrmPeakChart } from '@/components/ui/crm-peak-chart'
import type { UsageResponse } from './ai-types'

const MODE_LABELS: Record<string, string> = {
  auto_reply: 'WhatsApp auto-reply',
  draft: 'Inbox draft',
  playground: 'Playground',
  test: 'Connection test',
  website_import: 'Website import',
  assistant: 'In-app assistant',
}

export default function AiUsage() {
  const [data, setData] = useState<UsageResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [days, setDays] = useState(30)

  const load = useCallback(async (range: number) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/ai/usage?days=${range}`)
      if (res.ok) setData(await res.json())
    } catch {
      /* keep previous */
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load(days)
  }, [days, load])

  if (loading && !data) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'hsl(var(--primary))' }} />
      </div>
    )
  }

  const totals = data?.totals
  const hasData = (totals?.calls || 0) > 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '900px' }}>
      <div style={{ display: 'flex', gap: '6px' }}>
        {[7, 30, 90].map((r) => (
          <button
            key={r}
            onClick={() => setDays(r)}
            className="text-[12px] font-semibold"
            style={{
              padding: '6px 14px',
              borderRadius: '999px',
              border: `1px solid ${days === r ? 'hsl(var(--primary))' : 'hsl(var(--divider))'}`,
              background: days === r ? 'hsl(var(--primary))' : 'var(--bg-surface)',
              color: days === r ? 'hsl(var(--primary-foreground))' : 'var(--text-3)',
              cursor: 'pointer',
            }}
          >
            {r} days
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
        <Stat icon={<MessageSquare className="w-4 h-4" />} label="AI calls" value={(totals?.calls || 0).toLocaleString()} />
        <Stat icon={<Coins className="w-4 h-4" />} label="Total tokens" value={(totals?.total_tokens || 0).toLocaleString()} />
        <Stat icon={<Clock className="w-4 h-4" />} label="Avg latency" value={`${totals?.avg_latency_ms || 0} ms`} />
        <Stat
          icon={<AlertTriangle className="w-4 h-4" />}
          label="Failures"
          value={(totals?.failures || 0).toLocaleString()}
          danger={(totals?.failures || 0) > 0}
        />
      </div>

      <section className="flex flex-col gap-3 min-w-0">
        <div className="px-0.5">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">Tokens per day</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Daily token consumption across the last {data?.days ?? days} days
          </p>
        </div>
        {hasData ? (
          <CrmPeakChart
            height={310}
            points={(data?.series || []).map(day => ({ label: format(parseISO(day.date), 'MMM d, yyyy'), value: day.tokens }))}
            value={totals?.total_tokens || 0}
            valueLabel="tokens"
            title="Total tokens"
            caption={`Last ${data?.days ?? days} days`}
            updatedText="Tokens per day"
          />
        ) : (
          <div className="rounded-[20px] border border-dashed bg-card/50">
            <Empty />
          </div>
        )}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
        <Breakdown
          title="By surface"
          rows={(data?.by_mode || []).map((m) => ({ label: MODE_LABELS[m.mode] || m.mode, calls: m.calls, tokens: m.tokens }))}
        />
        <Breakdown
          title="By model"
          rows={(data?.by_model || []).map((m) => ({ label: m.model, calls: m.calls, tokens: m.tokens }))}
        />
      </div>

      <div className="card-surface p-5">
        <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '12px' }}>
          Recent calls
        </div>
        {(data?.recent || []).length === 0 ? (
          <Empty />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {(data?.recent || []).map((row) => (
              <div
                key={row.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '9px 0',
                  borderBottom: '1px solid hsl(var(--divider))',
                  fontSize: '12.5px',
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: row.success ? '#16a34a' : '#dc2626',
                    flexShrink: 0,
                  }}
                />
                <span style={{ flex: 1, color: 'var(--text-1)', minWidth: 0 }}>
                  {MODE_LABELS[row.mode] || row.mode}
                  {row.error_message && (
                    <span style={{ color: '#dc2626', marginLeft: '6px' }}>— {row.error_message.slice(0, 70)}</span>
                  )}
                </span>
                <span style={{ color: 'var(--text-4)', flexShrink: 0 }}>{row.model}</span>
                <span style={{ color: 'var(--text-3)', flexShrink: 0, width: '70px', textAlign: 'right' }}>
                  {row.total_tokens} tok
                </span>
                <span style={{ color: 'var(--text-4)', flexShrink: 0, width: '86px', textAlign: 'right' }}>
                  {format(new Date(row.created_at), 'MMM d, HH:mm')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Stat({ icon, label, value, danger }: { icon: React.ReactNode; label: string; value: string; danger?: boolean }) {
  return (
    <div className="card-surface p-4">
      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: danger ? '#dc2626' : 'var(--text-3)' }}>
        {icon}
        <span className="text-[11.5px] font-semibold" style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          {label}
        </span>
      </div>
      <div className="text-[22px] font-bold" style={{ color: danger ? '#dc2626' : 'var(--text-1)', marginTop: '6px' }}>
        {value}
      </div>
    </div>
  )
}

const BREAKDOWN_COLOR_VARS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5']

function Breakdown({ title, rows }: { title: string; rows: Array<{ label: string; calls: number; tokens: number }> }) {
  const totalTokens = rows.reduce((sum, row) => sum + row.tokens, 0)

  return (
    <section className="flex flex-col gap-3 min-w-0">
      <div className="px-0.5">
        <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
      </div>
      {rows.length === 0 ? (
        <div className="rounded-[20px] border border-dashed bg-card/50">
          <Empty />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <CrmPeakChart
            height={240}
            collapsibleData={false}
            points={rows.map(row => ({ label: row.label, value: row.tokens }))}
            value={totalTokens}
            valueLabel="tokens"
            title={title === 'By surface' ? 'Tokens by surface' : 'Tokens by model'}
            caption="Category comparison"
            updatedText={title}
          />
          <div className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm divide-y divide-border/50">
            {rows.map((r, idx) => {
              const pct = totalTokens > 0 ? Math.round((r.tokens / totalTokens) * 100) : 0
              const colorVar = BREAKDOWN_COLOR_VARS[idx % BREAKDOWN_COLOR_VARS.length]
              return (
                <div key={r.label} className="px-3.5 py-2.5 transition-colors hover:bg-muted/35">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: `hsl(var(${colorVar}))` }}
                      />
                      <span className="truncate">{r.label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                      <span className="font-semibold text-foreground">{r.tokens.toLocaleString()}</span> tok · {r.calls} {r.calls === 1 ? 'call' : 'calls'}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted/80">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(pct, r.tokens > 0 ? 3 : 0)}%`,
                        backgroundColor: `hsl(var(${colorVar}))`,
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}

function Empty() {
  return (
    <div style={{ textAlign: 'center', padding: '28px 16px' }}>
      <Activity className="w-7 h-7 mx-auto" style={{ color: 'var(--text-4)' }} />
      <p className="text-[12.5px]" style={{ color: 'var(--text-3)', marginTop: '8px' }}>
        No AI activity in this period yet.
      </p>
    </div>
  )
}
