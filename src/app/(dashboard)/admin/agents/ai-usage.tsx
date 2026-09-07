'use client'

import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Activity, AlertTriangle, Clock, Coins, Loader2, MessageSquare } from 'lucide-react'
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import type { UsageResponse } from './ai-types'

const MODE_LABELS: Record<string, string> = {
  auto_reply: 'WhatsApp auto-reply',
  draft: 'Inbox draft',
  playground: 'Playground',
  test: 'Connection test',
  website_import: 'Website import',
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

      <div className="card-surface p-5">
        <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '14px' }}>
          Tokens per day
        </div>
        {hasData ? (
          <div style={{ height: '220px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.series || []} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="tokenFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--divider))" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10, fill: 'var(--text-4)' }}
                  tickFormatter={(v: string) => format(new Date(v), 'MMM d')}
                  interval="preserveStartEnd"
                  minTickGap={28}
                />
                <YAxis tick={{ fontSize: 10, fill: 'var(--text-4)' }} allowDecimals={false} width={52} />
                <Tooltip
                  contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid hsl(var(--divider))' }}
                  labelFormatter={(v) => format(new Date(v as string), 'EEEE, MMM d')}
                />
                <Area type="monotone" dataKey="tokens" stroke="hsl(var(--primary))" strokeWidth={2} fill="url(#tokenFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <Empty />
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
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

function Breakdown({ title, rows }: { title: string; rows: Array<{ label: string; calls: number; tokens: number }> }) {
  const max = Math.max(1, ...rows.map((r) => r.tokens))
  return (
    <div className="card-surface p-5">
      <div className="text-[13.5px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '12px' }}>
        {title}
      </div>
      {rows.length === 0 ? (
        <Empty />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {rows.map((r) => (
            <div key={r.label}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                <span style={{ color: 'var(--text-2)' }}>{r.label}</span>
                <span style={{ color: 'var(--text-4)' }}>
                  {r.tokens.toLocaleString()} tok · {r.calls} call{r.calls === 1 ? '' : 's'}
                </span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-raised)', overflow: 'hidden' }}>
                <div style={{ width: `${(r.tokens / max) * 100}%`, height: '100%', background: 'hsl(var(--primary))' }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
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
