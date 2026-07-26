'use client'

import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { format } from 'date-fns'
import { ArrowLeft, CheckCircle2, Loader2, RefreshCw, XCircle } from 'lucide-react'
import { stepMeta } from '@/lib/automations/meta'
import { EmptyState, MetaIcon, RunStatusPill } from './ui'
import type { Automation, AutomationLog } from './types'

interface ContactRef {
  name: string | null
  phone_number: string
}

export default function LogsPanel({
  automation,
  onBack,
}: {
  automation: Automation
  onBack: () => void
}) {
  const [logs, setLogs] = useState<AutomationLog[]>([])
  const [contacts, setContacts] = useState<Record<string, ContactRef>>({})
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/automations/${automation.id}/logs`)
      if (res.ok) {
        const data = await res.json()
        setLogs(data.logs || [])
        setContacts(data.contacts || {})
      }
    } catch {
      /* keep whatever we had */
    }
    setLoading(false)
  }, [automation.id])

  useEffect(() => {
    load()
  }, [load])

  const label = (contactId: string | null) => {
    if (!contactId) return 'No contact'
    const c = contacts[contactId]
    if (!c) return 'Deleted contact'
    return c.name || `+${c.phone_number}`
  }

  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <button type="button" onClick={onBack} className="btn-secondary" style={{ padding: '7px 11px' }}>
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <div style={{ flex: 1, minWidth: '180px' }}>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>
            {automation.name}
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Every run, with the outcome of each step. Newest first.
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary" disabled={loading}>
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          Refresh
        </button>
      </div>

      {loading && logs.length === 0 ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--teal-600)' }} />
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          title="No runs yet"
          description="Once the trigger fires, every run shows up here with a step-by-step breakdown — including exactly why a step failed."
        />
      ) : (
        <div style={{ display: 'grid', gap: '8px', maxWidth: '820px' }}>
          {logs.map((log) => {
            const open = expanded === log.id
            return (
              <div key={log.id} className="card-surface" style={{ overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => setExpanded(open ? null : log.id)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '12px 14px',
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <RunStatusPill status={log.status} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
                      {label(log.contact_id)}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-3)' }}>
                      Triggered by {log.trigger_event.replace(/_/g, ' ')} ·{' '}
                      {(log.steps_executed || []).length} step
                      {(log.steps_executed || []).length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-4)', whiteSpace: 'nowrap' }}>
                    {format(new Date(log.created_at), 'd MMM, HH:mm')}
                  </div>
                </button>

                {open && (
                  <div style={{ borderTop: '1px solid var(--border)', padding: '12px 14px' }}>
                    {log.error_message && (
                      <div
                        className="text-[12px]"
                        style={{
                          background: '#fef2f2',
                          border: '1px solid #fecaca',
                          color: '#991b1b',
                          padding: '9px 11px',
                          borderRadius: '8px',
                          marginBottom: '11px',
                          lineHeight: 1.55,
                        }}
                      >
                        {log.error_message}
                      </div>
                    )}

                    <div style={{ display: 'grid', gap: '7px' }}>
                      {(log.steps_executed || []).map((result, i) => {
                        const meta = stepMeta(result.step_type)
                        const ok = result.status === 'success'
                        return (
                          <div
                            key={`${result.step_id}-${i}`}
                            style={{ display: 'flex', gap: '9px', alignItems: 'flex-start' }}
                          >
                            {ok ? (
                              <CheckCircle2 className="w-4 h-4" style={{ color: '#16a34a', flexShrink: 0, marginTop: '1px' }} />
                            ) : (
                              <XCircle className="w-4 h-4" style={{ color: '#dc2626', flexShrink: 0, marginTop: '1px' }} />
                            )}
                            <span style={{ color: meta.color, flexShrink: 0, marginTop: '1px' }}>
                              <MetaIcon name={meta.icon} className="w-3.5 h-3.5" />
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)' }}>
                                {meta.label}
                              </div>
                              <div
                                className="text-[11.5px]"
                                style={{ color: ok ? 'var(--text-3)' : '#b91c1c', lineHeight: 1.5 }}
                              >
                                {result.detail}
                              </div>
                            </div>
                          </div>
                        )
                      })}

                      {(log.steps_executed || []).length === 0 && (
                        <div className="text-[12px]" style={{ color: 'var(--text-4)' }}>
                          This run recorded no steps.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </motion.div>
  )
}
