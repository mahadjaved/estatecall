'use client'

import { useState, useEffect, useCallback } from 'react'
import { DashboardLink, useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus,
  Building2,
  Search,
  Loader2,
  Trash2,
  Eye,
  Pencil,
  Star,
  MapPin,
  Bed,
  Bath,
  Square,
  Power,
  PowerOff,
  Filter,
  Globe2,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  PROPERTY_TYPES,
  LISTING_STATUSES,
  type Listing,
  type PropertyType,
  type ListingStatus,
} from '@/types'
import { addToast } from '@/lib/toast-store'
import ListingFormModal from './listing-form-modal'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { TAB_PARAM } from '@/lib/search/registry'
import { cn, formatPrice } from '@/lib/utils'
import { requireWrittenRow } from '@/lib/crm/write-result'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { usePendingActions } from '@/hooks/use-pending-actions'

export default function ListingsPage() {
  const confirm = useConfirm()
  const { actions, run } = usePendingActions()
  const { canEdit } = useModuleAccess('listings')
  const { navigate } = useDashboardNavigation()
  const { currency } = useBusinessCurrency()
  const { websiteEnabled, loading: websiteStateLoading } = useWebsiteEnabled()
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingListing, setEditingListing] = useState<Listing | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<ListingStatus | 'all'>('all')
  const [typeFilter, setTypeFilter] = useState<PropertyType | 'all'>('all')
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  const fetchListings = useCallback(async () => {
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

      setAgents(agentsData ?? [])

      const { data, error } = await supabase
        .from('listings')
        .select('*')
        .eq('business_id', business.id)
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: sortOrder === 'asc' })

      if (error) return false
      setListings(data ?? [])
      return true
    } catch {
      return false
    } finally {
      setLoading(false)
    }
  }, [sortOrder])

  useEffect(() => {
    fetchListings()
  }, [fetchListings])

  const filteredListings = listings.filter((l) => {
    const matchesSearch = searchQuery === '' ||
      l.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.city?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.street_address?.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'all' || l.status === statusFilter
    const matchesType = typeFilter === 'all' || l.property_type === typeFilter
    return matchesSearch && matchesStatus && matchesType
  })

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

  const mutateListing = async (id: string, changes?: Partial<Pick<Listing, 'is_featured' | 'is_active'>>) => {
    if (!canEdit || !businessId || pendingListings.current.has(id)) return
    pendingListings.current.add(id)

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
    } finally {
      pendingListings.current.delete(id)
    }
  }

  const deleteListing = (id: string) => mutateListing(id)
  const toggleFeatured = (listing: Listing) => mutateListing(listing.id, { is_featured: !listing.is_featured })
  const toggleActive = (listing: Listing) => mutateListing(listing.id, { is_active: !listing.is_active })

  const clearFilters = () => {
    setSearchQuery('')
    setStatusFilter('all')
    setTypeFilter('all')
  }

  // Listing management is fused with the built-in website builder. When the
  // builder is turned off, inventory lives on the realtor's own website, the
  // public listing pages are offline, and the AI answers from the imported
  // website knowledge instead — so this manager hides itself too.
  if (!websiteStateLoading && !websiteEnabled) {
    return <ListingsDisabledState />
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">Listings</h1>
          <p className="text-muted-foreground">Manage and showcase your property portfolio.</p>
        </div>
        {canEdit ? (
          <button onClick={openCreate} className="btn-primary h-11 px-6">
            <Plus className="w-5 h-5 mr-2" />
            Add Property
          </button>
        ) : null}
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
         {[
           { label: 'Total', value: listings.length, color: 'text-primary' },
           { label: 'Available', value: listings.filter(l => l.status === 'available').length, color: 'text-emerald-500' },
           { label: 'Pending', value: listings.filter(l => l.status === 'pending').length, color: 'text-amber-500' },
           { label: 'Sold/Rented', value: listings.filter(l => ['sold', 'rented'].includes(l.status)).length, color: 'text-blue-500' },
         ].map((stat) => (
           <div key={stat.label} className="bg-card border rounded-xl p-4 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">{stat.label}</p>
              <p className={cn("text-2xl font-black", stat.color)}>{loading ? '...' : stat.value}</p>
           </div>
         ))}
      </div>

      {/* Filters Bar */}
      <div className="bg-card border rounded-xl p-2 shadow-sm flex flex-col md:flex-row items-center gap-2">
         <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              className="w-full bg-transparent border-none focus:ring-0 text-sm pl-10 h-10"
              placeholder="Search by title, address, city..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
         </div>
         <div className="h-6 w-px bg-border hidden md:block" />
         <div className="flex items-center gap-2 w-full md:w-auto px-2">
            <Filter className="w-4 h-4 text-muted-foreground hidden lg:block" />
            <select
              className="bg-transparent text-sm border-none focus:ring-0 cursor-pointer h-10"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
            >
               <option value="all">All Status</option>
               {LISTING_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select
              className="bg-transparent text-sm border-none focus:ring-0 cursor-pointer h-10"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as any)}
            >
               <option value="all">All Types</option>
               {PROPERTY_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
         </div>
      </div>

      {/* Listings Grid/List */}
      <div className="space-y-4">
        {loading ? (
          <div className="grid gap-4">
            {[1,2,3].map(i => <div key={i} className="h-32 bg-muted animate-pulse rounded-xl" />)}
          </div>
        ) : filteredListings.length === 0 ? (
          <div className="bg-card border border-dashed rounded-2xl py-24 text-center">
             <Building2 className="w-12 h-12 text-muted/20 mx-auto mb-4" />
             <p className="text-muted-foreground font-medium">No properties found.</p>
             <button onClick={clearFilters} className="text-primary text-sm hover:underline mt-2">Clear filters</button>
          </div>
        ) : (
          <div className="grid gap-4">
            {filteredListings.map((listing) => (
              <div
                key={listing.id}
                className="group bg-card border rounded-xl overflow-hidden flex flex-col sm:flex-row sm:h-[148px] hover:shadow-md transition-shadow"
              >
                 {/* Thumbnail — fixed height so taller photos don't stretch the card */}
                 <div className="relative w-full sm:w-48 h-40 sm:h-[148px] bg-muted overflow-hidden flex-shrink-0 self-stretch sm:self-center">
                    {listing.photos?.[0] ? (
                      <img src={listing.photos[0]} alt="" className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-muted-foreground/20">
                         <Building2 className="w-12 h-12" />
                      </div>
                    )}
                    <div className="absolute top-2 left-2 flex flex-col gap-1">
                       {listing.is_featured && (
                         <span className="bg-amber-500 text-white text-[10px] font-bold px-2 py-1 rounded shadow-sm flex items-center gap-1">
                            <Star className="w-3 h-3 fill-current" /> FEATURED
                         </span>
                       )}
                       <span className={cn(
                         "text-[10px] font-bold px-2 py-1 rounded shadow-sm self-start uppercase",
                         listing.status === 'available' ? "bg-emerald-500 text-white" : "bg-zinc-800 text-zinc-100"
                       )}>
                          {listing.status}
                       </span>
                    </div>
                 </div>

                 {/* Content */}
                 <div className="flex-1 p-4 sm:p-5 flex flex-col min-w-0">
                    <div className="flex justify-between items-start gap-4 mb-2 min-w-0">
                       <div className="min-w-0 flex-1">
                          <h3 className="text-base font-bold truncate group-hover:text-primary transition-colors">{listing.title}</h3>
                          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1 truncate">
                             <MapPin className="w-3 h-3 shrink-0" />
                             <span className="truncate">{[listing.street_address, listing.city, listing.state].filter(Boolean).join(', ')}</span>
                          </p>
                       </div>
                       <div className="text-right flex-shrink-0">
                          <p className="text-lg font-black text-primary">
                             {formatPrice(listing.price, currency)}
                          </p>
                          <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold">
                             {listing.listing_type === 'for_rent' ? 'Per Month' : 'Total Price'}
                          </p>
                       </div>
                    </div>

                    <div className="flex items-center gap-4 mt-auto pt-3 border-t">
                       <div className="flex items-center gap-1 text-sm font-medium">
                          <Bed className="w-4 h-4 text-muted-foreground" /> {listing.bedrooms || 0}
                       </div>
                       <div className="flex items-center gap-1 text-sm font-medium">
                          <Bath className="w-4 h-4 text-muted-foreground" /> {listing.bathrooms || 0}
                       </div>
                       <div className="flex items-center gap-1 text-sm font-medium">
                          <Square className="w-4 h-4 text-muted-foreground" /> {listing.area_sqft?.toLocaleString() || 0} <span className="text-[10px] text-muted-foreground font-normal">sqft</span>
                       </div>
                       <div className="ml-auto flex items-center gap-1">
                          <OperationalAssignmentSelect
                            type="listing"
                            permission="listings"
                            recordId={listing.id}
                            value={listing.assigned_to}
                            compact
                            onAssigned={(assigned_to) => setListings((current) => current.map((item) => item.id === listing.id ? { ...item, assigned_to } : item))}
                          />
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                onClick={() => navigate(`/admin/listings/${listing.id}`)}
                                className="p-2 hover:bg-muted rounded-lg transition-colors text-muted-foreground hover:text-primary"
                              >
                                 <Eye className="w-5 h-5" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>View Details</TooltipContent>
                          </Tooltip>
                          {canEdit ? (
                            <>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    onClick={() => openEdit(listing)}
                                    disabled={actions.has(listing.id)}
                                    className="p-2 hover:bg-muted rounded-lg transition-colors text-muted-foreground hover:text-foreground"
                                  >
                                    <Pencil className="w-5 h-5" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Edit Listing</TooltipContent>
                              </Tooltip>
                              <div className="w-px h-4 bg-border mx-1" />
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    onClick={() => toggleActive(listing)}
                                    disabled={actions.has(listing.id)}
                                    aria-busy={actions.get(listing.id) === 'active'}
                                    className={cn("p-2 rounded-lg transition-colors", listing.is_active ? "text-emerald-500 hover:bg-emerald-50" : "text-muted-foreground hover:bg-muted")}
                                  >
                                    {actions.get(listing.id) === 'active'
                                      ? <Loader2 className="w-5 h-5 motion-safe:animate-spin" />
                                      : listing.is_active ? <Power className="w-5 h-5" /> : <PowerOff className="w-5 h-5" />}
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>{listing.is_active ? "Active" : "Inactive"}</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    onClick={() => deleteListing(listing.id)}
                                    disabled={actions.has(listing.id)}
                                    aria-busy={actions.get(listing.id) === 'delete'}
                                    className="p-2 hover:bg-destructive/10 rounded-lg transition-colors text-muted-foreground hover:text-destructive"
                                  >
                                    {actions.get(listing.id) === 'delete'
                                      ? <Loader2 className="w-5 h-5 motion-safe:animate-spin" />
                                      : <Trash2 className="w-5 h-5" />}
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Delete</TooltipContent>
                              </Tooltip>
                            </>
                          ) : null}
                       </div>
                    </div>
                 </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <AnimatePresence>
        {canEdit && modalOpen && (
          <ListingFormModal
            listing={editingListing}
            agents={agents}
            onClose={() => { setModalOpen(false); setEditingListing(null) }}
            onSaved={handleSaved}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/** Shown when the built-in website builder is disabled: listings are managed
 *  on the realtor's own website, so this manager is intentionally offline. */
function ListingsDisabledState() {
  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Listings</h1>
        <p className="text-muted-foreground">Manage and showcase your property portfolio.</p>
      </div>

      <div className="bg-card border rounded-xl p-10 shadow-sm max-w-2xl text-center mx-auto">
        <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center mx-auto mb-4">
          <Globe2 className="w-6 h-6 text-muted-foreground" />
        </div>
        <h2 className="text-lg font-semibold">Your own website is the source of truth</h2>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
          The built-in website builder is turned off, so EstateCall&apos;s listing manager and its
          public listing pages are disabled too. Nothing was deleted — your saved listings are kept
          for when you re-enable the builder.
        </p>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
          Your AI assistant now answers listing questions from the knowledge imported from your own
          website.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mt-6">
          <DashboardLink
            href={`/admin/agents?${TAB_PARAM}=website-import`}
            className="btn-primary h-10 px-5 inline-flex items-center"
          >
            <Globe2 className="w-4 h-4 mr-2" />
            Open Website Knowledge Import
          </DashboardLink>
          <DashboardLink
            href="/admin/website"
            className="h-10 px-5 inline-flex items-center rounded-lg border text-sm font-medium hover:bg-muted transition-colors"
          >
            Re-enable the website builder
          </DashboardLink>
        </div>
      </div>
    </div>
  )
}
