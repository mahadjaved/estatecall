'use client'

import { useState, useEffect, useCallback, type MouseEvent } from 'react'
import { useParams } from 'next/navigation'
import { ArrowLeft, ArrowUpRight, Check, Copy, Loader2, MoreHorizontal, Pencil, Power, Star, Trash2, Upload } from 'lucide-react'
import { DashboardLink, useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { useModuleAccess } from '@/hooks/use-business-access'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { usePendingActions } from '@/hooks/use-pending-actions'
import { getAccessibleBusiness } from '@/lib/business/access'
import { requireWrittenRow } from '@/lib/crm/write-result'
import { createClient } from '@/lib/supabase/client'
import { addToast } from '@/lib/toast-store'
import { formatDate } from '@/lib/utils'
import { LISTING_STATUSES, LISTING_TYPES, PROPERTY_TYPES, type Listing, type ListingStatus } from '@/types'
import { ListingImage, ListingPrice, ListingStatusBadge, listingAddress } from '../listing-display'
import ListingFormModal from '../listing-form-modal'
import PhotoLightbox from '../photo-lightbox'

export default function ListingDetailRoute() {
  const { id } = useParams<{ id: string }>()
  return <ListingDetailPage key={id} listingId={id} />
}

function ListingDetailPage({ listingId }: { listingId: string }) {
  const confirm = useConfirm()
  const { actions, run } = usePendingActions()
  const { canEdit, businessId, isOwner } = useModuleAccess('listings')
  const { navigate } = useDashboardNavigation()
  const pending = actions.get(listingId)
  const { currency } = useBusinessCurrency()

  const [listing, setListing] = useState<Listing | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [editor, setEditor] = useState<'details' | 'photos' | null>(null)
  const [editorTrigger, setEditorTrigger] = useState<HTMLButtonElement | null>(null)
  const [galleryTrigger, setGalleryTrigger] = useState<HTMLButtonElement | null>(null)
  const [copied, setCopied] = useState(false)
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  const fetchListing = useCallback(async () => {
    setLoadFailed(false)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (!business) return

      const { data, error } = await supabase.from('listings').select('*')
        .eq('id', listingId).eq('business_id', business.id).maybeSingle()
      if (error) throw error

      if (data) {
        const { data: agentsData } = await supabase.from('agents').select('id, name')
          .eq('business_id', business.id).eq('is_active', true)
        setAgents(agentsData ?? [])
      }
      setListing(data)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [listingId])

  useEffect(() => {
    void fetchListing()
  }, [fetchListing])

  const mutateListing = async (
    action: string,
    changes?: Partial<Pick<Listing, 'is_active' | 'is_visible_to_ai' | 'is_featured' | 'status' | 'agent_id'>>,
    successTitle?: (saved: Listing) => string,
  ) => {
    if (!listing || !canEdit || !businessId) return

    await run(listing.id, action, async () => {
      try {
        if (!changes) {
          const ok = await confirm({
            title: 'Delete this listing?',
            description: 'The listing and its photos will be permanently removed.',
            confirmLabel: 'Delete listing',
            destructive: true,
          })
          if (!ok) return

          requireWrittenRow(await createClient().from('listings').delete()
            .eq('id', listing.id).eq('business_id', businessId).select('id').maybeSingle(),
          'Could not confirm listing deletion. Refresh before retrying.')
          addToast({ title: 'Listing deleted', type: 'success', variant: 'full' })
          navigate('/admin/listings')
          return
        }

        const saved = requireWrittenRow<Listing>(await createClient().from('listings').update(changes)
          .eq('id', listing.id).eq('business_id', businessId).select('*').maybeSingle(),
        'Could not confirm the listing update. Refresh before retrying.')
        setListing(saved)
        if (successTitle) addToast({ title: successTitle(saved), type: 'success', variant: 'compact' })
      } catch (error) {
        addToast({
          title: error instanceof Error ? error.message : 'Could not confirm the listing change. Refresh before retrying.',
          type: 'error',
          variant: 'compact',
        })
      }
    })
  }

  const deleteListing = () => mutateListing('delete')


  const toggleVisibleToAI = () => {
    if (!listing) return
    return mutateListing(
      'visibility',
      { is_visible_to_ai: !listing.is_visible_to_ai },
      (saved) => saved.is_visible_to_ai ? 'Visible to AI' : 'Hidden from AI',
    )
  }

  const copyId = async () => {
    if (!listing) return
    try {
      await navigator.clipboard.writeText(listing.id)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      addToast({ title: 'Couldn’t copy listing ID', type: 'error', variant: 'compact' })
    }
  }

  const openEditor = (event: MouseEvent<HTMLButtonElement>, section: 'details' | 'photos') => {
    setEditorTrigger(event.currentTarget)
    setEditor(section)
  }

  const openPhoto = (event: MouseEvent<HTMLButtonElement>, index: number) => {
    setGalleryTrigger(event.currentTarget)
    setLightboxIndex(index)
  }

  const backLink = (
    <Button asChild variant="ghost" size="sm" className="-ml-2">
      <DashboardLink href="/admin/listings"><ArrowLeft />Listings</DashboardLink>
    </Button>
  )

  if (loading || !listing) {
    return (
      <div className="space-y-6 pb-16">
        {backLink}
        {loading ? (
          <div className="space-y-5" role="status">
            <span className="sr-only">Loading listing</span>
            <Skeleton className="h-8 w-56 max-w-full" />
            <Skeleton className="aspect-video w-full max-w-2xl rounded-lg" />
          </div>
        ) : (
          <div className="space-y-3 border-t pt-6">
            <h1 className="text-2xl font-semibold tracking-tight">{loadFailed ? 'Couldn’t load listing' : 'Listing not found'}</h1>
            {loadFailed && <Button variant="outline" onClick={() => { setLoading(true); void fetchListing() }}>Try again</Button>}
          </div>
        )}
      </div>
    )
  }

  const address = listingAddress(listing)
  const photos = listing.photos?.filter(Boolean) ?? []
  const propertyLabel = PROPERTY_TYPES.find(({ value }) => value === listing.property_type)?.label ?? listing.property_type
  const listingLabel = LISTING_TYPES.find(({ value }) => value === listing.listing_type)?.label ?? listing.listing_type
  const currentAgent = listing.agent_id ? agents.find(({ id }) => id === listing.agent_id) : null
  const facts = [
    { label: 'Property type', value: propertyLabel },
    { label: 'Listing type', value: listingLabel },
    { label: 'Bedrooms', value: listing.bedrooms },
    { label: 'Bathrooms', value: listing.bathrooms },
    { label: 'Area', value: listing.area_sqft == null ? null : `${listing.area_sqft.toLocaleString()} sq ft` },
    { label: 'Parking spaces', value: listing.parking },
    { label: 'Year built', value: listing.year_built },
    { label: 'Date listed', value: formatDate(listing.created_at) },
  ]

  return (
    <div className="space-y-6 pb-16">
      {backLink}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="min-w-0 space-y-2">
          <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{listing.title}</h1>
          {address && <p className="break-words text-sm text-muted-foreground">{address}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <ListingStatusBadge listing={listing} />
            {listing.is_featured && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Star className="size-3.5" />Featured</span>
            )}
          </div>
        </div>
        {canEdit && (
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" onClick={(event) => openEditor(event, 'details')} disabled={Boolean(pending)}><Pencil />Edit listing</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Listing actions" disabled={Boolean(pending)} aria-busy={Boolean(pending)}>
                  {pending ? <Loader2 className="motion-safe:animate-spin" /> : <MoreHorizontal />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void mutateListing('active', { is_active: !listing.is_active })}>
                  <Power />{listing.is_active ? 'Deactivate listing' : 'Activate listing'}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void deleteListing()}>
                  <Trash2 />Delete listing
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)] lg:gap-10">
        <div className="min-w-0 space-y-7">
          <section aria-labelledby="listing-photos" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="listing-photos" className="text-base font-semibold">Photos</h2>
              <div className="flex flex-wrap items-center gap-2">
                {photos.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={(event) => openPhoto(event, 0)}>View all ({photos.length})</Button>
                )}
                {canEdit && (
                  <Button size="sm" variant="outline" disabled={Boolean(pending)} onClick={(event) => openEditor(event, 'photos')}>
                    <Upload />Add photos
                  </Button>
                )}
              </div>
            </div>
            {photos.length ? (
              <div className="space-y-2">
                <button type="button" className="block w-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" aria-label="Open cover photo" onClick={(event) => openPhoto(event, 0)}>
                  <ListingImage src={photos[0]} className="aspect-[16/10] max-h-[28rem] w-full rounded-lg" />
                </button>
                {photos.length > 1 && (
                  <div className="grid max-w-xl grid-cols-3 gap-2">
                    {photos.slice(1, 4).map((photo, i) => (
                      <button key={i} type="button" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" aria-label={`Open photo ${i + 2}`} onClick={(event) => openPhoto(event, i + 1)}>
                        <ListingImage src={photo} className="aspect-video rounded-md" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : <p className="py-3 text-sm text-muted-foreground">No photos added.</p>}
          </section>

          <section aria-labelledby="property-details" className="space-y-4 border-t pt-5">
            <h2 id="property-details" className="text-base font-semibold">Property details</h2>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
              {facts.filter(({ value }) => value != null && value !== '').map(({ label, value }) => (
                <div key={label} className="min-w-0 space-y-1">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="break-words text-sm">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {listing.description && (
            <section className="space-y-3 border-t pt-5">
              <h2 className="text-base font-semibold">Description</h2>
              <p className="max-w-prose whitespace-pre-wrap break-words text-sm leading-relaxed">{listing.description}</p>
            </section>
          )}
          {listing.features?.length > 0 && (
            <section className="space-y-3 border-t pt-5">
              <h2 className="text-base font-semibold">Features</h2>
              <ul className="grid list-disc gap-x-8 gap-y-2 pl-5 text-sm sm:grid-cols-2">
                {listing.features.map((feature, i) => <li key={i} className="break-words">{feature}</li>)}
              </ul>
            </section>
          )}
        </div>

        <aside className="min-w-0 space-y-5 border-t pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <div>
            <p className="text-sm text-muted-foreground">{listing.listing_type === 'for_rent' ? 'Rent' : 'Asking price'}</p>
            <p className="mt-1 text-2xl"><ListingPrice listing={listing} currency={currency} /></p>
            {listing.virtual_tour_url && (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <a href={listing.virtual_tour_url} target="_blank" rel="noopener noreferrer">Open virtual tour<ArrowUpRight /></a>
              </Button>
            )}
          </div>

          <section className="space-y-4 border-t pt-5">
            <h2 className="text-base font-semibold">Listing settings</h2>
            {canEdit && (
              <div className="space-y-2">
                <Label htmlFor="listing-status">Status</Label>
                <Select value={listing.status} disabled={Boolean(pending)} onValueChange={(value) => void mutateListing(value, { status: value as ListingStatus }, () => 'Status updated')}>
                  <SelectTrigger id="listing-status" aria-busy={LISTING_STATUSES.some(({ value }) => value === pending)}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LISTING_STATUSES.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {isOwner && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">Sales agent</span>
                <OperationalAssignmentSelect
                  type="listing"
                  permission="listings"
                  recordId={listing.id}
                  value={listing.assigned_to}
                  compact
                  onAssigned={(assigned_to) => setListing((current) => current ? { ...current, assigned_to } : current)}
                />
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="listing-ai-visibility">Visible to AI</Label>
              <Switch id="listing-ai-visibility" checked={listing.is_visible_to_ai} disabled={!canEdit || Boolean(pending)} aria-busy={pending === 'visibility'} onCheckedChange={() => void toggleVisibleToAI()} />
            </div>
            <div className="space-y-2">
              {canEdit ? (
                <>
                  <Label htmlFor="listing-ai-agent">AI agent</Label>
                  <Select
                    value={listing.agent_id || 'default'}
                    disabled={Boolean(pending)}
                    onValueChange={(value) => void mutateListing('agent', { agent_id: value === 'default' ? null : value }, () => 'Agent assigned')}
                  >
                    <SelectTrigger id="listing-ai-agent" aria-busy={pending === 'agent'}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">Default agent</SelectItem>
                      {listing.agent_id && !currentAgent && <SelectItem value={listing.agent_id} disabled>Unavailable agent</SelectItem>}
                      {agents.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </>
              ) : (
                <p className="flex flex-wrap justify-between gap-2 text-sm">
                  <span>AI agent</span>
                  <span className="text-muted-foreground">{currentAgent?.name ?? (listing.agent_id ? 'Unavailable agent' : 'Default agent')}</span>
                </p>
              )}
            </div>
          </section>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
            <span className="text-muted-foreground">Listing ID</span>
            <Button variant="ghost" size="sm" aria-label={copied ? 'Listing ID copied' : 'Copy listing ID'} onClick={() => void copyId()}>
              <span className="font-mono text-xs">{listing.id.slice(0, 8)}…</span>
              {copied ? <Check /> : <Copy />}
            </Button>
          </div>
        </aside>
      </div>

      {lightboxIndex !== null && photos.length > 0 && (
        <PhotoLightbox photos={photos} initialIndex={lightboxIndex} returnFocus={galleryTrigger} onClose={() => setLightboxIndex(null)} />
      )}
      {canEdit && editor && (
        <ListingFormModal
          listing={listing}
          agents={agents}
          focusPhotos={editor === 'photos'}
          returnFocus={editorTrigger}
          onClose={() => setEditor(null)}
          onSaved={(saved) => {
            setListing(saved)
            setEditor(null)
            addToast({ title: 'Listing saved', type: 'success', variant: 'compact' })
          }}
        />
      )}
    </div>
  )
}
