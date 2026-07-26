/**
 * GET /api/ai/usage?days=30
 *
 * Aggregated token spend for the Usage tab: totals, a daily series, and a
 * breakdown by mode and model, plus the most recent calls.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface UsageRow {
  id: string
  mode: string
  provider: string
  model: string
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  latency_ms: number | null
  success: boolean
  error_message: string | null
  created_at: string
}

export async function GET(request: NextRequest) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const days = Math.min(Math.max(Number(request.nextUrl.searchParams.get('days')) || 30, 1), 365)
  const since = new Date(Date.now() - days * 86_400_000).toISOString()

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('ai_usage_log')
    .select('*')
    .eq('business_id', auth.businessId)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(5000)

  if (error) {
    console.error('[ai] usage query failed:', error.message)
    return NextResponse.json({ error: 'Failed to load usage' }, { status: 500 })
  }

  const rows = (data || []) as UsageRow[]

  const totals = {
    calls: rows.length,
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
    failures: 0,
    avg_latency_ms: 0,
  }

  const byMode = new Map<string, { calls: number; tokens: number }>()
  const byModel = new Map<string, { calls: number; tokens: number; provider: string }>()
  const byDay = new Map<string, { calls: number; tokens: number }>()

  let latencySum = 0
  let latencyCount = 0

  for (const row of rows) {
    totals.prompt_tokens += row.prompt_tokens
    totals.completion_tokens += row.completion_tokens
    totals.total_tokens += row.total_tokens
    if (!row.success) totals.failures += 1

    if (typeof row.latency_ms === 'number') {
      latencySum += row.latency_ms
      latencyCount += 1
    }

    const mode = byMode.get(row.mode) || { calls: 0, tokens: 0 }
    mode.calls += 1
    mode.tokens += row.total_tokens
    byMode.set(row.mode, mode)

    const model = byModel.get(row.model) || { calls: 0, tokens: 0, provider: row.provider }
    model.calls += 1
    model.tokens += row.total_tokens
    byModel.set(row.model, model)

    const day = row.created_at.slice(0, 10)
    const bucket = byDay.get(day) || { calls: 0, tokens: 0 }
    bucket.calls += 1
    bucket.tokens += row.total_tokens
    byDay.set(day, bucket)
  }

  totals.avg_latency_ms = latencyCount ? Math.round(latencySum / latencyCount) : 0

  // Dense daily series so the chart has no gaps.
  const series: Array<{ date: string; calls: number; tokens: number }> = []
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)
    const bucket = byDay.get(date)
    series.push({ date, calls: bucket?.calls || 0, tokens: bucket?.tokens || 0 })
  }

  return NextResponse.json({
    days,
    totals,
    series,
    by_mode: [...byMode.entries()].map(([mode, v]) => ({ mode, ...v })).sort((a, b) => b.tokens - a.tokens),
    by_model: [...byModel.entries()].map(([model, v]) => ({ model, ...v })).sort((a, b) => b.tokens - a.tokens),
    recent: rows.slice(0, 25),
  })
}
