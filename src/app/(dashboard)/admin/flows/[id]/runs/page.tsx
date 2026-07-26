'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Loader2, PlayCircle } from 'lucide-react'

type Run = {
  id: string
  status: string
  current_node_key: string | null
  started_at: string
  last_advanced_at: string
  ended_at: string | null
  end_reason: string | null
}

export default function FlowRunsPage() {
  const params = useParams<{ id: string }>()
  const [runs, setRuns] = useState<Run[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const res = await fetch(`/api/flows/${params.id}/runs`)
      if (res.ok && !cancelled) setRuns((await res.json()).runs || [])
      if (!cancelled) setLoading(false)
    })()
    return () => { cancelled = true }
  }, [params.id])

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <Link href={`/admin/flows/${params.id}`} className="btn-secondary !p-2"><ArrowLeft className="w-4 h-4" /></Link>
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Flow runs</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Recent executions and state for this flow.</p>
        </div>
      </div>

      <div className="card-surface overflow-hidden">
        {loading ? <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div> : runs.length === 0 ? (
          <div className="p-10 text-center"><PlayCircle className="w-9 h-9 mx-auto" style={{ color: 'var(--text-4)' }} /><p className="text-[13px] mt-3" style={{ color: 'var(--text-3)' }}>No runs recorded yet.</p></div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {runs.map((run) => <div key={run.id} className="p-4 flex items-center justify-between gap-4"><div><div className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{run.status}</div><div className="text-[12px]" style={{ color: 'var(--text-3)' }}>Current node: {run.current_node_key || '—'} · Started {new Date(run.started_at).toLocaleString()}</div></div><div className="text-[11px]" style={{ color: 'var(--text-4)' }}>{run.end_reason || (run.ended_at ? new Date(run.ended_at).toLocaleString() : 'In progress')}</div></div>)}
          </div>
        )}
      </div>
    </div>
  )
}
