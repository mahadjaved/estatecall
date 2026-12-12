'use client'

import { useState, useEffect, useCallback, Suspense } from 'react'
import { LayoutGrid, List, Loader2, MoreHorizontal, Pencil, Plus, Power, Search, Star, Trash2 } from 'lucide-react'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { useModuleAccess } from '@/hooks/use-business-access'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { usePendingActions } from '@/hooks/use-pending-actions'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { readFilteredRows } from '@/lib/dashboard/read-filtered-rows'
import { getAccessibleBusiness } from '@/lib/business/access'
import { requireWrittenRow } from '@/lib/crm/write-result'
import { TAB_PARAM } from '@/lib/search/registry'
import { createClient } from '@/lib/supabase/client'
import { addToast } from '@/lib/toast-store'
import { cn } from '@/lib/utils'
import { LISTING_STATUSES, LISTING_TYPES, PROPERTY_TYPES, type Listing, type ListingStatus, type PropertyType } from '@/types'
import { ListingImage, ListingPrice, ListingStatusBadge, listingAddress } from './listing-display'
import ListingFormModal from './listing-form-modal'

export default function ListingsPage() {
  return <Suspense fallback={null}><Listings /></Suspense>
}

function Listings() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const status = params.get('status')
  const linkedStatus = LISTING_STATUSES.find(({ value }) => value === status)?.value
  const type = params.get('type')
  const listingType = type === 'for_sale' || type === 'for_rent' || type === 'other' ? type : null
  const publication = params.get('published')
  const published = publication === 'true' ? true : publication === 'false' ? false : null
  const mineOnly = params.get('assignment') === 'mine'
  const dashboardFilter = Boolean(linkedStatus || listingType || published !== null || mineOnly)
  const confirm = useConfirm()
  const { actions, run } = usePendingActions()
  const { canEdit, businessId, isOwner } = useModuleAccess('listings')
  const { currency } = useBusinessCurrency()
  const { websiteEnabled, loading: websiteStateLoading } = useWebsiteEnabled()
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [viewMode, setViewMode] = useState<'list' | 'blocks'>('list')

  useEffect(() => {
    if (sessionStorage.getItem('crm-listings-view') === 'blocks') setViewMode('blocks')
  }, [])

  const changeView = (view: 'list' | 'blocks') => {
    setViewMode(view)
    sessionStorage.setItem('crm-listings-view', view)
  }
  const [modalOpen, setModalOpen] = useState(false)
  const [editingListing, setEditingListing] = useState<Listing | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [localStatus, setLocalStatus] = useState<ListingStatus | 'all'>('all')
  const statusFilter = linkedStatus ?? localStatus

  function setStatusFilter(value: ListingStatus | 'all') {
    setLocalStatus(value)
    if (!linkedStatus) return
    const next = new URLSearchParams(params)
    if (value === 'all') next.delete('status')
    else next.set('status', value)
    router.replace(next.size ? pathname + '?' + next : pathname, { scroll: false })
  }
  const [typeFilter, setTypeFilter] = useState<PropertyType | 'all'>('all')
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  const fetchListings = useCallback(async (signal?: AbortSignal) => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return false

      const business = await getAccessibleBusiness(supabase, user, 'id')

      if (!business) {
        return false
      }

      const { data: agentsData } = await supabase
        .from('agents')
        .select('id, name')
        .eq('business_id', business.id)
        .eq('is_active', true)

      if (signal?.aborted) return false
      setAgents(agentsData ?? [])

      const buildQuery = () => {
        let query = supabase.from('listings').select('*').eq('business_id', business.id)
        if (linkedStatus) query = query.eq('status', linkedStatus)
        if (listingType === 'other') query = query.or('listing_type.is.null,listing_type.not.in.(for_sale,for_rent)')
        else if (listingType) query = query.eq('listing_type', listingType)
        if (published !== null) query = query.eq('is_active', published)
        if (mineOnly) query = query.eq('assigned_to', user.id)
        return signal ? query.abortSignal(signal) : query
      }
      if (dashboardFilter) {
        const rows = await readFilteredRows<Listing>((after, limit) => {
          const query = buildQuery().order('id').limit(limit)
          return after ? query.gt('id', after) : query
        })
        if (!signal?.aborted) setListings(rows)
      } else {
        const { data, error } = await buildQuery().order('is_featured', { ascending: false }).order('created_at', { ascending: false })
        if (error) return false
        if (!signal?.aborted) setListings(data ?? [])
      }
      return true
    } catch {
      return false
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [dashboardFilter, linkedStatus, listingType, published, mineOnly])

  const loadListings = useCallback(async (signal?: AbortSignal) => {
    const loaded = await fetchListings(signal)
    if (!signal?.aborted) setLoadFailed(!loaded)
  }, [fetchListings])

  useEffect(() => {
    const controller = new AbortController()
    void loadListings(controller.signal)
    return () => controller.abort()
  }, [loadListings])

  const query = searchQuery.trim().toLowerCase()
  const hasFilters = dashboardFilter || Boolean(query) || statusFilter !== 'all' || typeFilter !== 'all'
  const filteredListings = listings.filter((listing) => (
    (!query || listing.title.toLowerCase().includes(query) || listingAddress(listing).toLowerCase().includes(query)) &&
    (statusFilter === 'all' || listing.status === statusFilter) &&
    (typeFilter === 'all' || listing.property_type === typeFilter) &&
    (published === null || listing.is_active === published)
  )).sort((a, b) => (
    Number(b.is_featured) - Number(a.is_featured) ||
    (new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) * (sortOrder === 'desc' ? 1 : -1)
  ))

  const openCreate = useCallback(() => {
    if (!canEdit) return
    setEditingListing(null)
    setModalOpen(true)
  }, [canEdit])

  // Lets global search ("Create new listing") open this modal directly.
  useDeepLinkAction({ new: openCreate })

  const openEdit = (listing: Listing) => {
    setEditingListing(listing)
    setModalOpen(true)
  }

  const refreshAfterSave = async () => {
    if (!await fetchListings()) {
      addToast({ title: 'Listing change saved. Refresh the page to see the latest records.', type: 'info', variant: 'compact' })
    }
  }

  const handleSaved = (saved: Listing) => {
    setModalOpen(false)
    setEditingListing(null)
    setListings((current) => current.some((listing) => listing.id === saved.id)
      ? current.map((listing) => listing.id === saved.id ? saved : listing)
      : [saved, ...current])
    addToast({ title: 'Listing saved', type: 'success', variant: 'compact' })
    void refreshAfterSave()
  }

  const mutateListing = async (id: string, action: 'delete' | 'active', changes?: Pick<Listing, 'is_active'>) => {
    if (!canEdit || !businessId) return

    await run(id, action, async () => {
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
            .eq('id', id).eq('business_id', businessId).select('id').maybeSingle(),
          'Could not confirm listing deletion. Refresh before retrying.')
          setListings((current) => current.filter((listing) => listing.id !== id))
          addToast({ title: 'Listing deleted', type: 'success', variant: 'compact' })
        } else {
          const saved = requireWrittenRow<Listing>(await createClient().from('listings').update(changes)
            .eq('id', id).eq('business_id', businessId).select('*').maybeSingle(),
          'Could not confirm the listing update. Refresh before retrying.')
          setListings((current) => current.map((listing) => listing.id === id ? saved : listing))
        }

        await refreshAfterSave()
      } catch (error) {
        addToast({
          title: error instanceof Error ? error.message : 'Could not confirm the listing change. Refresh before retrying.',
          type: 'error',
          variant: 'compact',
        })
      }
    })
  }

  const deleteListing = (id: string) => mutateListing(id, 'delete')
  const toggleActive = (listing: Listing) => mutateListing(listing.id, 'active', { is_active: !listing.is_active })

  const clearFilters = () => {
    setSearchQuery('')
    setLocalStatus('all')
    if (dashboardFilter) {
      const next = new URLSearchParams(params)
      for (const key of ['status', 'type', 'published', 'assignment']) next.delete(key)
      router.replace(next.size ? pathname + '?' + next : pathname, { scroll: false })
    }
    setTypeFilter('all')
  }


  const isList = viewMode === 'list'
  const isLoading = loading || websiteStateLoading

  if (!websiteStateLoading && !websiteEnabled) return <ListingsDisabledState />

  return (
    <div className="space-y-6 pb-16">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Listings</h1>
        {canEdit && (
          <Button onClick={openCreate}>
            <Plus />
            Add listing
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-auto sm:min-w-48 sm:flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            className="h-9 pl-9"
            aria-label="Search listings by title or address"
            placeholder="Search listings…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </div>
        <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as ListingStatus | 'all')}>
          <SelectTrigger aria-label="Filter by status" className="h-9 w-auto min-w-28 gap-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {LISTING_STATUSES.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={(value) => setTypeFilter(value as PropertyType | 'all')}>
          <SelectTrigger aria-label="Filter by property type" className="h-9 w-auto min-w-28 gap-2">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {PROPERTY_TYPES.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <div role="group" aria-label="Listing view" className="ml-auto inline-flex shrink-0 rounded-md border bg-background p-0.5">
          <Button type="button" variant={isList ? 'secondary' : 'ghost'} size="sm" className="h-8 px-2" aria-pressed={isList} onClick={() => changeView('list')}>
            <List />
            List
          </Button>
          <Button type="button" variant={isList ? 'ghost' : 'secondary'} size="sm" className="h-8 px-2" aria-pressed={!isList} onClick={() => changeView('blocks')}>
            <LayoutGrid />
            Blocks
          </Button>
        </div>
      </div>

      {dashboardFilter && (
        <div className="flex flex-wrap items-center gap-2">
          {listingType && <span className="rounded-full bg-muted px-3 py-1 text-sm">{listingType === 'other' ? 'Other type' : LISTING_TYPES.find(({ value }) => value === listingType)?.label}</span>}
          {published !== null && <span className="rounded-full bg-muted px-3 py-1 text-sm">{published ? 'Published' : 'Unpublished'}</span>}
          {mineOnly && <span className="rounded-full bg-muted px-3 py-1 text-sm">Assigned to me</span>}
          <Button variant="ghost" size="sm" onClick={clearFilters}>Clear dashboard filters</Button>
        </div>
      )}
      <section aria-label="Listing results" aria-busy={isLoading}>
        {!isLoading && !loadFailed && listings.length > 0 && (
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-3">
            <div className="flex flex-wrap items-center gap-x-2">
              <p className="text-sm text-muted-foreground" role="status">
                {filteredListings.length} {filteredListings.length === 1 ? 'listing' : 'listings'}
                {hasFilters && ` of ${listings.length}`}
              </p>
              {hasFilters && !dashboardFilter && <Button variant="ghost" size="sm" className="h-8" onClick={clearFilters}>Clear filters</Button>}
            </div>
            <Select value={sortOrder} onValueChange={(value) => setSortOrder(value === 'asc' ? 'asc' : 'desc')}>
              <SelectTrigger aria-label="Sort by date added" className="h-8 w-auto gap-2 border-0 bg-transparent px-2">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="desc">Newest first</SelectItem>
                <SelectItem value="asc">Oldest first</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        {isLoading ? (
          <div className={isList ? 'space-y-2' : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'} aria-hidden="true">
            {[1, 2, 3].map((item) => <Skeleton key={item} className={isList ? 'h-20 rounded-md' : 'aspect-[4/3] rounded-lg'} />)}
          </div>
        ) : loadFailed ? (
          <div className="space-y-3 border-t py-12 text-center">
            <p role="alert" className="text-sm">Couldn’t load listings.</p>
            <Button variant="outline" size="sm" onClick={() => { setLoading(true); void loadListings() }}>Try again</Button>
          </div>
        ) : filteredListings.length === 0 ? (
          <div className="space-y-3 border-t py-12 text-center">
            <p className="text-sm">{listings.length ? 'No listings match your filters.' : 'No listings yet.'}</p>
            {!listings.length && canEdit && <Button variant="outline" size="sm" onClick={openCreate}>Add listing</Button>}
          </div>
        ) : (
          <ul className={isList ? 'divide-y border-y' : 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3'}>
            {filteredListings.map((listing) => {
              const busy = actions.has(listing.id)
              const address = listingAddress(listing)
              const property = PROPERTY_TYPES.find((type) => type.value === listing.property_type)?.label
              const listingType = LISTING_TYPES.find((type) => type.value === listing.listing_type)?.label
              const specs = [
                listing.bedrooms != null && `${listing.bedrooms} bed`,
                listing.bathrooms != null && `${listing.bathrooms} bath`,
                listing.area_sqft != null && `${listing.area_sqft.toLocaleString()} sq ft`,
              ].filter(Boolean).join(' · ')

              return (
                <li key={listing.id} className={cn(
                  'group relative min-w-0 transition-colors hover:bg-muted/40',
                  isList ? 'flex flex-wrap items-stretch sm:flex-nowrap' : 'flex flex-col rounded-lg border bg-card'
                )}>
                  <DashboardLink
                    href={`/admin/listings/${listing.id}`}
                    className={cn(
                      'min-w-0 flex-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                      isList ? 'grid basis-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-3 sm:basis-auto sm:px-2 lg:grid-cols-[auto_minmax(0,1fr)_minmax(6rem,9rem)_auto] lg:gap-x-4'
                        : 'flex flex-col rounded-t-lg'
                    )}
                  >
                    <ListingImage
                      className={isList ? 'row-span-2 h-12 w-16 rounded-md lg:row-span-1 lg:h-14 lg:w-20' : 'aspect-[16/9] w-full rounded-t-lg'}
                      src={listing.photos?.[0]}
                      loading="lazy"
                    />
                    <div className={cn('min-w-0', !isList && 'px-4 pt-4')}>
                      <div className="flex min-w-0 items-start gap-2">
                        <h2 className={cn('min-w-0 break-words font-medium', isList ? 'text-sm' : 'text-base')}>
                          {listing.title}
                        </h2>
                        {listing.is_featured && <Star className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" role="img" aria-label="Featured" />}
                      </div>
                      {address && <p className="mt-1 break-words text-sm text-muted-foreground">{address}</p>}
                      <p className="mt-1 text-xs text-muted-foreground">{[property, listingType, specs].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className={cn(
                      'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm',
                      isList ? 'col-start-2 lg:col-start-auto lg:contents' : 'mt-auto px-4 pb-4 pt-3'
                    )}>
                      <ListingPrice listing={listing} currency={currency} />
                      <ListingStatusBadge listing={listing} />
                    </div>
                  </DashboardLink>
                  {(isOwner || canEdit) && <div className={cn('flex min-w-0 items-center gap-1',
                    isList ? 'ml-auto justify-end pb-2 sm:pb-0 sm:pl-2' : 'justify-between border-t px-4 py-2')}>
                    <OperationalAssignmentSelect
                      type="listing"
                      permission="listings"
                      recordId={listing.id}
                      value={listing.assigned_to}
                      compact
                      onAssigned={(assigned_to) => setListings((current) => current.map((item) => item.id === listing.id ? { ...item, assigned_to } : item))}
                    />
                    {canEdit ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="ml-auto size-8 shrink-0" aria-label={`Actions for ${listing.title}`} disabled={busy} aria-busy={busy}>
                            {busy ? <Loader2 className="motion-safe:animate-spin" /> : <MoreHorizontal />}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openEdit(listing)}><Pencil />Edit listing</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void toggleActive(listing)}><Power />{listing.is_active ? 'Deactivate' : 'Activate'}</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void deleteListing(listing.id)}>
                            <Trash2 />Delete listing
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {canEdit && modalOpen && (
        <ListingFormModal
          listing={editingListing}
          agents={agents}
          onClose={() => { setModalOpen(false); setEditingListing(null) }}
          onSaved={handleSaved}
        />
      )}
    </div>
  )
}

function ListingsDisabledState() {
  return (
    <div className="space-y-6 pb-16">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Listings</h1>
      <div className="max-w-xl space-y-3 border-t pt-6">
        <h2 className="text-base font-medium">The website builder is off</h2>
        <p className="text-sm text-muted-foreground">Re-enable the builder to manage your saved listings, or import listings from your own website for the AI agent.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild><DashboardLink href="/admin/website">Website settings</DashboardLink></Button>
          <Button asChild variant="outline"><DashboardLink href={`/admin/agents?${TAB_PARAM}=website-import`}>Website knowledge import</DashboardLink></Button>
        </div>
      </div>
    </div>
  )
}
