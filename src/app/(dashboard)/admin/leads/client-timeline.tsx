'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'

interface Activity {
  item_key: string
  occurred_at: string
  kind: string
  detail: string | null
  record_id: string
  contact_id: string | null
}

const labels: Record<string, string> = {
  inquiry: 'Inquiry',
  profile_updated: 'Client profile edited',
  notes_updated: 'Client notes edited',
  client_assignment: 'Client assignment changed',
  conversation_assignment: 'Conversation transferred',
  history_linked: 'History linked by owner',
  viewing: 'Viewing',
  transcript: 'Website transcript',
  whatsapp_message: 'WhatsApp message',
  whatsapp_note: 'WhatsApp note',
  whatsapp_transfer: 'WhatsApp transfer',
  voice_session: 'Website voice session',
  opportunity_created: 'Opportunity created',
  opportunity_updated: 'Opportunity updated',
  opportunity_reassigned: 'Opportunity reassigned',
  opportunity_paused: 'Opportunity paused',
  opportunity_closed: 'Opportunity closed',
  opportunity_reopened: 'Opportunity reopened',
  task_added: 'Supporting action added',
  task_started: 'Action started',
  task_deferred: 'Action deferred',
  task_cancelled: 'Action cancelled',
  task_completed: 'Action completed',
  call_logged: 'Call outcome recorded',
  consent_recorded: 'Communication consent recorded',
}

export function ClientTimeline({ businessId, leadId, onTranscript }: {
  businessId: string
  leadId: string
  onTranscript: (id: string) => void
}) {
  const [rows, setRows] = useState<Activity[]>([])
  const [more, setMore] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const pending = useRef(false)
  const scope = useRef<string | null>(null)
  const load = useCallback(async (tail?: Activity) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError(false)
    const requestScope = scope.current
    try {
      const { data, error: readError } = await createClient().rpc('crm_client_timeline', {
        p_business: businessId, p_lead: leadId, p_before: tail?.occurred_at ?? null, p_key: tail?.item_key ?? null,
      })
      if (readError) throw readError
      if (scope.current !== requestScope) return
      setRows((current) => [...(tail ? current : []), ...(data ?? []).slice(0, 30)])
      setMore((data?.length ?? 0) > 30)
    } catch {
      if (scope.current === requestScope) setError(true)
    } finally {
      if (scope.current === requestScope) {
        setBusy(false)
        pending.current = false
      }
    }
  }, [businessId, leadId])
  useEffect(() => {
    scope.current = crypto.randomUUID()
    pending.current = false
    void load()
    return () => { scope.current = null }
  }, [load])

  return <div className="space-y-2">
    {rows.map((row) => <div key={row.item_key} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
      <div>
        <p className="font-medium">{labels[row.kind] ?? 'Client activity'}</p>
        <p className="text-muted-foreground break-words">{new Date(row.occurred_at).toLocaleString()}{row.detail && ' · ' + row.detail.replaceAll('_', ' ')}</p>
      </div>
      {row.contact_id && <Button size="sm" variant="link" asChild><Link href={'/admin/whatsapp?contact=' + row.contact_id}>Open thread</Link></Button>}
      {row.kind === 'transcript' && <Button size="sm" variant="link" onClick={() => onTranscript(row.record_id)}>View transcript</Button>}
    </div>)}
    {error && <p role="alert" className="text-sm text-destructive">Activity could not be loaded.</p>}
    {!busy && !error && !more && !rows.length && <p className="text-sm text-muted-foreground">No linked client activity yet.</p>}
    {more && <Button variant="outline" size="sm" disabled={busy} onClick={() => void load(rows.at(-1))}>
      {busy ? 'Loading…' : error ? 'Retry' : rows.length ? 'More activity' : 'Load activity'}
    </Button>}
  </div>
}
