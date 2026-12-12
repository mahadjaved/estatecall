'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type Candidate = { id: string; name: string; email?: string | null; phone?: string | null }
interface Review {
  id: string
  kind: string
  reason: string
  canLink: boolean
  claimed?: { name?: string; email?: string; phone?: string; notes?: string }
  legacy?: { id: string; lead_name?: string; lead_email?: string; visitor_name?: string; visitor_email?: string; scheduled_at?: string; created_at?: string }
  candidates: Candidate[]
}

export function IdentityReviews({ open, onClose, onResolved, clients }: {
  open: boolean; onClose: () => void; onResolved: () => void; clients: Candidate[]
}) {
  const [reviews, setReviews] = useState<Review[]>([])
  const [offset, setOffset] = useState(0)
  const [next, setNext] = useState<number | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async (page: number, signal?: AbortSignal) => {
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/crm/identity-reviews?offset=' + page, { signal })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error)
      setReviews(payload.reviews)
      setNext(payload.next)
      setOffset(page)
      setActive(null)
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : 'Could not load identity reviews.')
    } finally {
      if (!signal?.aborted) setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    void load(0, controller.signal)
    return () => controller.abort()
  }, [load, open])

  const decide = async (review: Review, clientId: string | null) => {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/crm/identity-reviews', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reviewId: review.id, clientId }),
      })
      if (!res.ok) throw new Error((await res.json()).error)
      onResolved()
      await load(offset)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save review.')
      setBusy(false)
    }
  }

  return <Dialog open={open} onOpenChange={(value) => { if (!value) onClose() }}>
    <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Identity reviews</DialogTitle>
        <DialogDescription>Check overlapping details and attach unlinked history to the correct client.</DialogDescription>
      </DialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {busy && <p role="status" className="text-sm text-muted-foreground">Working…</p>}
      {!busy && !error && reviews.length === 0 && <p className="text-sm text-muted-foreground">No reviews on this page.</p>}
      {reviews.map((review) => {
        const legacy = review.legacy
        const options = [...new Map([...review.candidates, ...clients].map((client) => [client.id, client])).values()]
        return <section key={review.id} className="space-y-2 rounded-md border p-3 text-sm">
          <p className="font-medium">{review.reason}</p>
          <p className="text-muted-foreground">
            {[review.kind?.replace('_', ' '), review.claimed?.name ?? legacy?.lead_name ?? legacy?.visitor_name,
              review.claimed?.email ?? legacy?.lead_email ?? legacy?.visitor_email, review.claimed?.phone,
              legacy?.scheduled_at ?? legacy?.created_at].filter(Boolean).join(' · ')}
          </p>
          {review.candidates.length > 0 && <p>Possible matches: {review.candidates.map((candidate) => candidate.name).join(', ')}</p>}
          {active === review.id && <div className="space-y-2">
            <label htmlFor={'client-' + review.id}>Client ID</label>
            <Input id={'client-' + review.id} list={'choices-' + review.id} value={selected}
              onChange={(event) => setSelected(event.target.value)} placeholder="Choose a client or paste the client ID" />
            <datalist id={'choices-' + review.id}>
              {options.map((candidate) => <option key={candidate.id} value={candidate.id}>
                {[candidate.name, candidate.email, candidate.phone].filter(Boolean).join(' · ')}
              </option>)}
            </datalist>
            <Button size="sm" disabled={busy || !selected.trim()} onClick={() => void decide(review, selected.trim())}>Link history</Button>
          </div>}
          <div className="flex gap-2">
            {review.canLink && active !== review.id && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setActive(review.id); setSelected('') }}>Choose client</Button>}
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide(review, null)}>Keep separate</Button>
          </div>
        </section>
      })}
      <div className="flex gap-2">
        {offset > 0 && <Button variant="outline" disabled={busy} onClick={() => void load(Math.max(offset - 25, 0))}>Previous</Button>}
        {next !== null && <Button variant="outline" disabled={busy} onClick={() => void load(next)}>Next</Button>}
      </div>
    </DialogContent>
  </Dialog>
}
