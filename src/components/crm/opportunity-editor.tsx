'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { interests, representations, stages, type requirementsSchema } from '@/lib/crm/work-contract'
import type { z } from 'zod'
import { fieldStyle, selectStyle, formText, NextActionEditor, readTask, useWorkSave, WorkSelect, label } from './work-form'

type Requirements = z.infer<typeof requirementsSchema>

export interface Opportunity {
  id: string
  title: string
  intent: keyof typeof stages
  stage: string
  state: 'active' | 'paused' | 'won' | 'lost'
  version: number
  owner_id: string
  representation: string
  interest: string
  pause_reason: string | null
  review_at: string | null
  review_timezone: string | null
  loss_reason: string | null
  requirements: {
    currency: string; budget_min: number | null; budget_max: number | null; bedrooms: number | null
    move_date: string | null; details: Requirements['details']
  } | null
}

export interface OwnerOption { id: string; name: string }

function RequirementsForm({ opportunity }: { opportunity?: Opportunity }) {
  const { currency } = useBusinessCurrency()
  const stored = opportunity?.requirements
  const [currencyInput, setCurrencyInput] = useState<string | null>(stored?.currency ?? null)
  return <details open className="space-y-3 rounded-md border p-3">
    <summary className="cursor-pointer text-sm font-medium">Requirements and readiness</summary>
    <div className="grid gap-2 sm:grid-cols-3">
      <label className={fieldStyle}>Minimum budget
        <Input name="budgetMin" type="number" min="0" step="0.01" defaultValue={stored?.budget_min ?? ''} />
      </label>
      <label className={fieldStyle}>Maximum budget
        <Input name="budgetMax" type="number" min="0" step="0.01" defaultValue={stored?.budget_max ?? ''} />
      </label>
      <label className={fieldStyle}>Currency
        <Input name="currency" value={currencyInput ?? currency} maxLength={3} pattern="[A-Za-z]{3}" required
          onChange={(event) => setCurrencyInput(event.target.value.toUpperCase())} />
      </label>
      <label className={fieldStyle}>Bedrooms
        <Input name="bedrooms" type="number" min="0" max="100" defaultValue={stored?.bedrooms ?? ''} />
      </label>
      <label className={fieldStyle}>Target move date
        <Input name="moveDate" type="date" defaultValue={stored?.move_date ?? ''} />
      </label>
      <label className={fieldStyle}>Timeline
        <Input name="timeline" maxLength={200} defaultValue={stored?.details.timeline || ''} placeholder="Within three months" />
      </label>
      <WorkSelect field="financing" title="Financing" values={['unknown', 'cash', 'mortgage', 'other']} initial={stored?.details.financing} />
      <WorkSelect field="preapproval" title="Preapproval" values={['unknown', 'pending', 'approved', 'not_applicable']} initial={stored?.details.preapproval} />
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className={fieldStyle}>Areas
        <Input name="areas" defaultValue={stored?.details.areas.join(', ') || ''} placeholder="Comma-separated areas" />
      </label>
      <label className={fieldStyle}>Property types
        <Input name="propertyTypes" defaultValue={stored?.details.propertyTypes.join(', ') || ''} placeholder="House, townhouse" />
      </label>
    </div>
    <label className={fieldStyle}>Must-haves
      <Input name="mustHaves" defaultValue={stored?.details.mustHaves.join(', ') || ''} placeholder="Parking, step-free access" />
    </label>
    <label className={fieldStyle}>Other preferences
      <Textarea name="preferences" maxLength={2000} defaultValue={stored?.details.preferences || ''} />
    </label>
  </details>
}

function readRequirements(form: FormData) {
  const list = (key: string) => formText(form, key).split(',').map((word) => word.trim()).filter(Boolean)
  const number = (key: string) => formText(form, key) === '' ? null : Number(formText(form, key))
  return {
    currency: formText(form, 'currency'), budgetMin: number('budgetMin'), budgetMax: number('budgetMax'),
    bedrooms: number('bedrooms'), moveDate: formText(form, 'moveDate') || null,
    details: {
      areas: list('areas'), propertyTypes: list('propertyTypes'), mustHaves: list('mustHaves'),
      preferences: formText(form, 'preferences'), financing: formText(form, 'financing'),
      preapproval: formText(form, 'preapproval'), timeline: formText(form, 'timeline'),
    },
  }
}

export function OpportunityEditor({ clientId, opportunity, owners, actorId, onClose, onSaved }: {
  clientId: string; opportunity?: Opportunity; owners: OwnerOption[]; actorId: string
  onClose: () => void; onSaved: () => void
}) {
  const [intent, setIntent] = useState<keyof typeof stages>(opportunity?.intent ?? 'buyer')
  const work = useWorkSave(clientId)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const saved = await work.submit(
      opportunity ? '/api/crm/opportunities/' + opportunity.id : '/api/crm/opportunities',
      opportunity ? 'PATCH' : 'POST',
      () => {
        const profile = {
          title: formText(form, 'title'), stage: formText(form, 'stage'), requirements: readRequirements(form),
          interest: formText(form, 'interest'), representation: formText(form, 'representation'),
        }
        return opportunity ? { ...profile, command: 'update', version: opportunity.version }
          : { ...profile, intent, ownerId: formText(form, 'ownerId'), nextAction: readTask(form) }
      },
    )
    if (saved) onSaved()
  }
  return <form onSubmit={(event) => void submit(event)} className="space-y-3">
    <h3 className="font-semibold">{opportunity ? 'Edit opportunity' : 'New opportunity'}</h3>
    <label className={fieldStyle}>Title <Input name="title" defaultValue={opportunity?.title ?? ''} placeholder="Buy a home near the city" required maxLength={160} /></label>
    <div className="grid gap-2 sm:grid-cols-2">
      {!opportunity && <label className={fieldStyle}>Intent
        <select className={selectStyle} value={intent} onChange={(event) => setIntent(event.target.value === 'seller' ? 'seller' : 'buyer')}>
          <option value="buyer">Buyer</option><option value="seller">Seller</option>
        </select>
      </label>}
      {!opportunity && <label className={fieldStyle}>Owner
        <select className={selectStyle} name="ownerId" defaultValue={actorId} required>
          {owners.map((owner) => <option value={owner.id} key={owner.id}>{owner.name}</option>)}
        </select>
      </label>}
      <WorkSelect key={intent} field="stage" title="Stage" values={stages[intent]} initial={opportunity?.stage} />
      <WorkSelect field="interest" title="Interest" values={interests} initial={opportunity?.interest} />
      <WorkSelect field="representation" title="Representation" values={representations} initial={opportunity?.representation} />
    </div>
    <RequirementsForm opportunity={opportunity} />
    {!opportunity && <NextActionEditor title="Primary next action" />}
    {work.error && <p role="alert" className="text-sm text-destructive">{work.error}</p>}
    <div className="flex gap-2">
      <Button type="submit" disabled={work.saving || work.stale}>{work.saving ? 'Saving…' : 'Save opportunity'}</Button>
      <Button type="button" variant="outline" disabled={work.saving} onClick={onClose}>{work.stale ? 'Close and reload' : 'Cancel'}</Button>
      {opportunity && <span className="self-center text-sm text-muted-foreground">{label(opportunity.intent)}</span>}
    </div>
  </form>
}
