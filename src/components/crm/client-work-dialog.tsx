'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { ClientConsent } from './client-consent'
import { NextActions } from './next-actions'
import { OpportunityEditor, type Opportunity, type OwnerOption } from './opportunity-editor'
import { DueFields, NextActionEditor, fieldStyle, formText, getWork, label, readDue, readTask, selectStyle, useWorkSave } from './work-form'

interface WorkList {
  opportunities: Opportunity[]
  next: number | null
  owners: OwnerOption[]
  ownerNames: Record<string, string>
  actorId: string
  canEdit: boolean
  isOwner: boolean
}

type Transition = 'pause' | 'won' | 'lost' | 'reopen' | 'reassign'

function ChangeOpportunity({ clientId, opportunity, owners, action, onExit }: {
  clientId: string; opportunity: Opportunity; owners: OwnerOption[]; action: Transition; onExit: () => void
}) {
  const work = useWorkSave(clientId)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (await work.submit('/api/crm/opportunities/' + opportunity.id, 'PATCH', () => {
      const version = opportunity.version
      if (action === 'pause') {
        const reason = formText(form, 'reason')
        if (!formText(form, 'reviewTime')) return { command: 'pause_without_review', version, reason }
        const { dueAt, timezone } = readDue(form, 'review')
        return { command: 'pause', version, reason, reviewAt: dueAt, timezone }
      }
      if (action === 'reopen') return { command: 'reopen', version, nextAction: readTask(form) }
      if (action === 'reassign') return { command: 'reassign', version, ownerId: formText(form, 'ownerId') }
      return { command: 'close', version, state: action, reason: formText(form, 'reason') || undefined }
    })) onExit()
  }
  return <form className="space-y-3 rounded-md border p-3" onSubmit={(event) => void submit(event)}>
    <h3 className="font-semibold">{action === 'won' || action === 'lost' ? 'Close as ' + action : label(action)}</h3>
    {(action === 'pause' || action === 'lost') && <label className={fieldStyle}>Reason
      <Textarea name="reason" required maxLength={1000} />
    </label>}
    {action === 'pause' && <DueFields prefix="review" title="Review date and time (optional)" optional />}
    {action === 'reopen' && <NextActionEditor title="Primary action to resume work" />}
    {action === 'reassign' && <label className={fieldStyle}>New owner
      <select className={selectStyle} name="ownerId" required defaultValue={opportunity.owner_id}>
        {owners.map((owner) => <option value={owner.id} key={owner.id}>{owner.name}</option>)}
      </select>
      <span className="text-xs text-muted-foreground">Open actions move with this opportunity.</span>
    </label>}
    {(action === 'won' || action === 'lost') && <p className="text-sm text-muted-foreground">Closing this opportunity cancels its remaining open actions.</p>}
    {work.error && <p role="alert" className="text-sm text-destructive">{work.error}</p>}
    <div className="flex gap-2">
      <Button type="submit" disabled={work.saving || work.stale}>{work.saving ? 'Saving…' : 'Save change'}</Button>
      <Button type="button" variant="outline" disabled={work.saving} onClick={onExit}>{work.stale ? 'Close and reload' : 'Cancel'}</Button>
    </div>
  </form>
}

function OpportunityWorkspace({ clientId, opportunityId }: { clientId: string; opportunityId?: string }) {
  const [data, setData] = useState<WorkList | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<'new' | 'existing' | null>(null)
  const [transition, setTransition] = useState<Transition | null>(null)
  const [revision, setRevision] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ clientId, offset: String(offset) })
    if (opportunityId) params.set('opportunity', opportunityId)
    setLoading(true)
    setError('')
    void getWork<WorkList>('/api/crm/opportunities?' + params, controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) return
        setData(payload)
        setSelected((id) => payload.opportunities.some((op) => op.id === id) ? id : payload.opportunities[0]?.id ?? null)
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [clientId, opportunityId, offset, revision])

  const reload = () => setRevision((value) => value + 1)
  const resetMode = () => { setEdit(null); setTransition(null); reload() }
  if (error) return <div className="space-y-2"><p className="text-sm text-destructive" role="alert">{error}</p>
    <Button size="sm" variant="outline" onClick={reload}>Retry</Button></div>
  if (loading || !data) return <p className="text-sm text-muted-foreground" role="status">Loading opportunities…</p>

  const opportunity = data.opportunities.find((op) => op.id === selected)
  const canEdit = Boolean(opportunity && data.canEdit && (data.isOwner || opportunity.owner_id === data.actorId))
  const requirements = opportunity?.requirements
  const open = opportunity?.state === 'active' || opportunity?.state === 'paused'
  return <div className="space-y-4">
    {!edit && !transition && <div className="flex flex-wrap items-end justify-between gap-2">
      <label className={fieldStyle}>Opportunity
        {data.opportunities.length ? <select className={selectStyle} value={selected ?? ''}
          onChange={(event) => setSelected(event.target.value)}>
          {data.opportunities.map((op) => <option key={op.id} value={op.id}>{op.title} · {label(op.intent)} · {label(op.state)}</option>)}
        </select> : <span className="text-sm font-normal text-muted-foreground">No opportunities yet.</span>}
      </label>
      <div className="flex gap-2">
        {offset > 0 && <Button size="sm" variant="outline" onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</Button>}
        {data.next !== null && <Button size="sm" variant="outline" onClick={() => setOffset(data.next!)}>Next</Button>}
        {data.canEdit && !opportunityId && <Button onClick={() => setEdit('new')}>New opportunity</Button>}
      </div>
    </div>}
    {edit && <OpportunityEditor key={edit === 'new' ? 'new' : opportunity?.id} clientId={clientId}
      opportunity={edit === 'existing' ? opportunity : undefined} owners={data.owners} actorId={data.actorId}
      onClose={resetMode} onSaved={() => { if (edit === 'new') { setSelected(null); setOffset(0) } resetMode() }} />}
    {opportunity && !edit && <>
      <section className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{opportunity.title}</h3>
          <Badge variant="outline">{label(opportunity.intent)}</Badge>
          <Badge variant="secondary">{label(opportunity.state)}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {label(opportunity.stage)} · Owner {data.ownerNames[opportunity.owner_id] || data.owners.find((owner) => owner.id === opportunity.owner_id)?.name || 'Client team member'}
        </p>
        <p className="text-sm text-muted-foreground">Interest {label(opportunity.interest)} · Representation {label(opportunity.representation)}</p>
        {opportunity.pause_reason && <p className="text-sm">Paused · {opportunity.pause_reason}</p>}
        {opportunity.review_at && <p className="text-sm">
          {Date.parse(opportunity.review_at) <= now ? 'Review due' : 'Review on'} ·{' '}
          {new Date(opportunity.review_at).toLocaleString(undefined, { timeZone: opportunity.review_timezone || undefined, timeZoneName: 'short' })}
        </p>}
        {opportunity.loss_reason && <p className="text-sm">Loss reason · {opportunity.loss_reason}</p>}
        {requirements && <details className="text-sm">
          <summary className="cursor-pointer font-medium">Requirements</summary>
          <dl className="mt-2 grid gap-x-2 gap-y-1 sm:grid-cols-[auto_1fr]">
            {[
              ['Budget', [requirements.budget_min, requirements.budget_max].map((amount) => amount?.toLocaleString() ?? 'Any').join(' – ') + ' ' + requirements.currency],
              ['Areas', requirements.details.areas.join(', ')], ['Property types', requirements.details.propertyTypes.join(', ')],
              ['Bedrooms', requirements.bedrooms], ['Move date', requirements.move_date], ['Timeline', requirements.details.timeline],
              ['Financing', label(requirements.details.financing)], ['Preapproval', label(requirements.details.preapproval)],
              ['Must-haves', requirements.details.mustHaves.join(', ')], ['Preferences', requirements.details.preferences],
            ].map(([field, value]) => <div className="contents" key={field}><dt className="font-medium">{field}</dt><dd className="break-words text-muted-foreground">{value ?? 'Unspecified'}</dd></div>)}
          </dl>
        </details>}
        {canEdit && !transition && <div className="flex flex-wrap gap-2">
          {open && <Button variant="outline" size="sm" onClick={() => setEdit('existing')}>Edit details</Button>}
          {data.isOwner && open && <Button variant="outline" size="sm" onClick={() => setTransition('reassign')}>Change owner</Button>}
          {open && <Button variant="outline" size="sm" onClick={() => setTransition('pause')}>{opportunity.state === 'paused' ? 'Edit pause' : 'Pause'}</Button>}
          {opportunity.state !== 'active' && <Button variant="outline" size="sm" onClick={() => setTransition('reopen')}>{opportunity.state === 'paused' ? 'Resume' : 'Reopen'}</Button>}
          {open && <Button variant="outline" size="sm" onClick={() => setTransition('won')}>Close as won</Button>}
          {open && <Button variant="outline" size="sm" onClick={() => setTransition('lost')}>Close as lost</Button>}
        </div>}
      </section>
      {transition ? <ChangeOpportunity key={transition} clientId={clientId} opportunity={opportunity}
        owners={data.owners} action={transition} onExit={resetMode} />
        : <NextActions key={opportunity.id} clientId={clientId} opportunity={opportunity} canEdit={canEdit} now={now} onChanged={reload} />}
    </>}
  </div>
}

export function ClientWorkDialog({ clientId, clientName, opportunityId }: {
  clientId: string; clientName: string; opportunityId?: string
}) {
  const [open, setOpen] = useState(Boolean(opportunityId))
  return <>
    <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Opportunities &amp; consent</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{clientName}</DialogTitle>
          <DialogDescription>Track buying and selling work, next actions, and communication preferences.</DialogDescription>
        </DialogHeader>
        {open && <Tabs defaultValue="opportunities" key={clientId}>
          <TabsList>
            <TabsTrigger value="opportunities">Opportunities</TabsTrigger>
            <TabsTrigger value="consent">Communication consent</TabsTrigger>
          </TabsList>
          <TabsContent value="opportunities" className="mt-3"><OpportunityWorkspace clientId={clientId} opportunityId={opportunityId} /></TabsContent>
          <TabsContent value="consent" className="mt-3"><ClientConsent clientId={clientId} /></TabsContent>
        </Tabs>}
      </DialogContent>
    </Dialog>
  </>
}
