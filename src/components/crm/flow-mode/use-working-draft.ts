'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { emptyDraft, workingDraftSchema, type WorkingDraft } from '@/lib/crm/flow-mode/drafts'

type Status = 'loading' | 'ready' | 'saving' | 'saved' | 'error' | 'conflict'
type Entry = {
  value: WorkingDraft
  revision: number | null
  saved: string
  status: Status
  timer?: ReturnType<typeof setTimeout>
  job?: Promise<boolean>
}
type View = { id: string | null; value: WorkingDraft; status: Status; loaded: boolean }
const stored = (value: WorkingDraft) => ({ ...value, attachment: value.attachment ? { ...value.attachment, url: '' } : null })

export function useWorkingDraft(id: string | null, enabled: boolean) {
  const entries = useRef(new Map<string, Entry>())
  const selected = useRef<string | null>(null)
  const alive = useRef(false)
  const [view, setView] = useState<View>({ id: null, value: emptyDraft, status: 'loading', loaded: false })

  const publish = useCallback((contact: string, entry: Entry) => {
    if (alive.current && selected.current===contact) setView({ id: contact, value: entry.value, status: entry.status, loaded: entry.revision!==null })
  }, [])

  const persist = useCallback(async function save(contact: string): Promise<boolean> {
    const entry = entries.current.get(contact)
    if (!entry || entry.revision===null || entry.status==='conflict') return false
    if (entry.timer) clearTimeout(entry.timer)
    if (entry.job) {
      if (!await entry.job) return false
      return save(contact)
    }
    const payload = stored(entry.value)
    const fingerprint = JSON.stringify(payload)
    if (entry.saved===fingerprint) return true
    entry.status='saving'
    publish(contact,entry)
    const work = async () => {
      try {
        const response = await fetch('/api/crm/drafts/' + contact, {
          method:'PUT',headers:{'Content-Type':'application/json'},keepalive:true,
          body:JSON.stringify({version:entry.revision,payload}),
        })
        const data = await response.json()
        if (!response.ok || !Number.isInteger(data.version)) {
          entry.status=response.status===409?'conflict':'error'
          return false
        }
        entry.revision=data.version
        entry.saved=fingerprint
        entry.status='saved'
        return true
      } catch { entry.status='error'; return false }
      finally { publish(contact,entry) }
    }
    const job = work()
    entry.job = job
    const result = await job
    if (entry.job===job) entry.job=undefined
    if (result && JSON.stringify(stored(entry.value))!==entry.saved) return save(contact)
    return result
  },[publish])

  const restore = useCallback(async (contact: string) => {
    const prior = entries.current.get(contact)
    if (prior?.timer) clearTimeout(prior.timer)
    const entry: Entry = { value: prior?.value ?? emptyDraft, revision: null, saved:'',status:'loading' }
    entries.current.set(contact,entry)
    publish(contact,entry)
    try {
      const response=await fetch('/api/crm/drafts/' + contact,{cache:'no-store'})
      const body=await response.json()
      const parsed=workingDraftSchema.safeParse(body.payload)
      if (!response.ok || !parsed.success || !Number.isInteger(body.version)) throw new Error('Draft unavailable')
      entry.value=parsed.data
      entry.revision=body.version
      entry.saved=JSON.stringify(parsed.data)
      entry.status=body.version?'saved':'ready'
    } catch { entry.status='error' }
    if (entries.current.get(contact)===entry) publish(contact,entry)
  },[publish])

  useEffect(() => {
    alive.current=true
    return () => { alive.current=false }
  }, [])

  useEffect(() => {
    const contact=enabled?id:null
    selected.current=contact
    if (!contact) return
    const cached=entries.current.get(contact)
    if (cached) publish(contact,cached)
    else void restore(contact)
    const flush=()=>{void persist(contact)}
    window.addEventListener('pagehide',flush)
    return () => {
      selected.current=null
      window.removeEventListener('pagehide',flush)
      void persist(contact)
    }
  },[enabled,id,persist,publish,restore])

  const update = (patch: Partial<WorkingDraft> | ((value: WorkingDraft) => Partial<WorkingDraft>)) => {
    if (!enabled || !id) return
    const entry=entries.current.get(id)
    if (!entry || entry.revision===null || entry.status==='conflict' || entry.value.pendingId) return
    entry.value={...entry.value,...(typeof patch === 'function' ? patch(entry.value) : patch)}
    entry.status='saving'
    publish(id,entry)
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer=setTimeout(()=>void persist(id),450)
  }

  const beginSend = async (contact: string) => {
    const entry=entries.current.get(contact)
    if (!entry || entry.revision===null || entry.status==='conflict') return null
    if (!entry.value.pendingId) {
      entry.value={...entry.value,pendingId:crypto.randomUUID()}
      publish(contact,entry)
    }
    return await persist(contact) ? entry.value : null
  }

  const finishSend = async (contact: string, requestId: string, accepted: boolean) => {
    const entry=entries.current.get(contact)
    if (!entry || entry.value.pendingId!==requestId) return false
    entry.value=accepted?emptyDraft:{...entry.value,pendingId:null}
    publish(contact,entry)
    return persist(contact)
  }

  const current = enabled && view.id===id ? view : { id, value:emptyDraft,status:'loading' as const,loaded:false }
  return {
    ...current, update, beginSend, finishSend,
    flush: () => !enabled || !id ? Promise.resolve(true) : persist(id),
    reload: () => id ? restore(id) : Promise.resolve(),
    ready: enabled && view.id===id && view.loaded && view.status!=='conflict',
  }
}
