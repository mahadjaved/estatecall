'use client'

import { DashboardSkeleton } from '@/components/dashboard-skeleton'
import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  Pencil,
  Power,
  PowerOff,
  Loader2,
  Trash2,
  MapPin,
  Bed,
  Bath,
  Square,
  Car,
  Star,
  Copy,
  Check,
  Building2,
  Upload,
  Eye,
  Image,
  X,
  Globe,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { type Listing, PROPERTY_TYPES, LISTING_TYPES, LISTING_STATUSES } from '@/types'
import PhotoLightbox from '../photo-lightbox'
import { requireWrittenRow } from '@/lib/crm/write-result'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { usePendingActions } from '@/hooks/use-pending-actions'

export default function ListingDetailPage() {
  const confirm = useConfirm()
  const { actions, run } = usePendingActions()
  const { canEdit } = useModuleAccess('listings')
  const params = useParams()
  const { navigate } = useDashboardNavigation()
  const listingId = params.id as string

  const [listing, setListing] = useState<Listing | null>(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  const fetchListing = useCallback(async () => {
    const supabase = createClient()
    const { data } = await supabase
      .from('listings')
      .select('*')
      .eq('id', listingId)
      .single()

    if (data) {
      setListing(data)
      const { data: { user } } = await supabase.auth.getUser()
      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (business) {
        const { data: agentsData } = await supabase
          .from('agents')
          .select('id, name')
          .eq('business_id', business.id)
          .eq('is_active', true)
        setAgents(agentsData || [])
      }
    }
    setLoading(false)
  }, [listingId])

  useEffect(() => {
    fetchListing()
  }, [fetchListing])

  const mutateListing = async (
    changes?: Partial<Pick<Listing, 'is_active' | 'is_visible_to_ai' | 'is_featured' | 'status' | 'agent_id'>>,
    successTitle?: (saved: Listing) => string,
  ) => {
    if (!listing || !canEdit || !businessId || mutationPending.current) return
    mutationPending.current = true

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
        router.push('/admin/listings')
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
    } finally {
      mutationPending.current = false
    }
  }

  const toggleActive = () => listing && mutateListing({ is_active: !listing.is_active })
  const toggleVisibleToAI = () => listing && mutateListing(
    { is_visible_to_ai: !listing.is_visible_to_ai },
    (saved) => saved.is_visible_to_ai ? 'Visible to AI' : 'Hidden from AI',
  )
  const toggleFeatured = () => listing && mutateListing({ is_featured: !listing.is_featured })
  const updateStatus = (status: Listing['status']) => mutateListing({ status }, () => 'Status updated')
  const updateAgent = (agentId: string | null) => mutateListing({ agent_id: agentId }, () => 'Agent assigned')
  const deleteListing = () => mutateListing()

  const copyId = () => {
    if (!listing) return
    navigator.clipboard.writeText(listing.id)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (loading) return <DashboardSkeleton pathname="/admin/listings/detail" />

  if (!listing) {
    return (
      <div className="text-center py-12">
        <Building2 className="w-12 h-12 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
        <p className="text-[14px] font-medium" style={{ color: 'var(--text-3)' }}>Listing not found</p>
        <button onClick={() => navigate('/admin/listings')} className="btn-primary mt-4">
          Back to Listings
        </button>
      </div>
    )
  }

  const propertyLabel = PROPERTY_TYPES.find(t => t.value === listing.property_type)?.label || listing.property_type
  const listingLabel = LISTING_TYPES.find(t => t.value === listing.listing_type)?.label || listing.listing_type
  const photos = listing.photos || []

  return (
    <div className="animate-fade-in">
      {lightboxIndex !== null && photos.length > 0 && (
        <PhotoLightbox photos={photos} initialIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} />
      )}
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate('/admin/listings')}
            className="flex items-center gap-2 text-[13px] font-medium hover:underline"
            style={{ color: 'var(--text-3)' }}
          >
            <ArrowLeft className="w-4 h-4" />
            All Listings
          </button>
          <div className="h-5 w-px" style={{ background: 'hsl(var(--divider))' }} />
          <div>
            <h1 className="text-lg font-bold truncate max-w-md" style={{ color: 'var(--text-1)' }}>
              {listing.title}
            </h1>
            <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>Property ID: {listing.id.slice(0, 8)}...</p>
          </div>
        </div>
        {canEdit ? <div className="flex items-center gap-2">
          <button onClick={() => navigate('/admin/listings')} className="btn-secondary">
            <Pencil className="w-3.5 h-3.5" />
            Edit
          </button>
          <button
            onClick={() => void updateListing({ is_active: !listing.is_active }, 'active')}
            disabled={Boolean(pending)}
            aria-busy={pending === 'active'}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium transition-all ${
              listing.is_active
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                : 'bg-red-50 text-red-500 border border-red-200 hover:bg-red-100'
            }`}
          >
            {pending === 'active' ? <Loader2 className="size-3.5 motion-safe:animate-spin" /> :
              listing.is_active ? <Power className="size-3.5" /> : <PowerOff className="size-3.5" />}
            {listing.is_active ? 'Active' : 'Inactive'}
          </button>
          <button
            onClick={deleteListing}
            disabled={Boolean(pending)}
            aria-busy={pending === 'delete'}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium bg-red-500 text-white hover:bg-red-600 transition-all"
          >
            {pending === 'delete' ? <Loader2 className="size-3.5 motion-safe:animate-spin" /> : <Trash2 className="size-3.5" />}
            Delete
          </button>
        </div> : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Photo Gallery */}
          <div className="card-surface overflow-hidden">
            <div className="relative">
              {photos.length > 0 ? (
                <div className="flex gap-1" style={{ height: '440px' }}>
                  <div className="flex-1 relative cursor-pointer" onClick={() => setLightboxIndex(0)}>
                    <img
                      src={photos[0]}
                      alt={listing.title}
                      className="w-full h-full object-cover hover:opacity-90 transition-opacity"
                    />
                    <div className="absolute top-3 left-3 flex items-center gap-2">
                      <span className={`badge text-[10px] px-2.5 py-1 font-semibold ${
                        listing.status === 'available' ? 'bg-emerald-500 text-white border-emerald-600' :
                        listing.status === 'pending' ? 'bg-amber-500 text-white border-amber-600' :
                        listing.status === 'sold' ? 'bg-slate-600 text-white border-slate-700' :
                        'bg-slate-400 text-white border-slate-500'
                      }`}>
                        {LISTING_STATUSES.find(s => s.value === listing.status)?.label}
                      </span>
                      {listing.is_featured && (
                        <span className="badge text-[10px] px-2.5 py-1 font-semibold bg-amber-500 text-white border-amber-600">
                          <Star className="w-3 h-3" fill="currentColor" /> Featured
                        </span>
                      )}
                    </div>
                  </div>
                  {photos.length > 1 && (
                    <div className="w-56 flex flex-col gap-1">
                      {photos.slice(1, 4).map((photo, i) => (
                        <div key={i} className="flex-1 relative cursor-pointer" onClick={() => setLightboxIndex(i + 1)}>
                          <img src={photo} alt="" className="w-full h-full object-cover hover:opacity-90 transition-opacity" />
                          {i === 2 && photos.length > 4 && (
                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                              <span className="text-white text-[14px] font-semibold">+{photos.length - 4}</span>
                            </div>
                          )}
                        </div>
                      ))}
                      {photos.length < 4 && (
                        <div className="flex-1 flex items-center justify-center" style={{ background: 'var(--bg-subtle)' }}>
                          <Image className="w-8 h-8" style={{ color: 'var(--text-4)' }} />
                        </div>
                      )}
                    </div>
                  )}
                  {photos.length === 1 && (
                    <div className="w-56 flex flex-col gap-1">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="flex-1 flex items-center justify-center" style={{ background: 'var(--bg-subtle)' }}>
                          <Image className="w-8 h-8" style={{ color: 'var(--text-4)' }} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="h-64 flex items-center justify-center" style={{ background: 'var(--bg-subtle)' }}>
                  <div className="text-center">
                    <Building2 className="w-16 h-16 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
                    <p className="text-[14px] font-medium" style={{ color: 'var(--text-3)' }}>No photos yet</p>
                    <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>Upload photos to showcase this property</p>
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between px-4 py-3 border-t" style={{ borderColor: 'hsl(var(--divider))' }}>
              <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-3)' }}>
                <Image className="w-4 h-4" />
                {photos.length} photo{photos.length !== 1 ? 's' : ''} - First photo is the cover
              </div>
              <div className="flex items-center gap-2">
                <button className="btn-secondary !text-[12px] !py-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  Add Photos
                </button>
                {photos.length > 0 && (
                  <button onClick={() => setLightboxIndex(0)} className="btn-secondary !text-[12px] !py-1.5">
                    <Eye className="w-3.5 h-3.5" />
                    View All
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Title & Price */}
          <div className="card-surface p-5">
            <div className="flex items-start justify-between mb-2">
              <div>
                <h2 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>{listing.title}</h2>
                {(listing.street_address || listing.city) && (
                  <div className="flex items-center gap-1.5 mt-1">
                    <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--teal-600)' }} />
                    <span className="text-[13px]" style={{ color: 'var(--text-3)' }}>
                      {[listing.street_address, listing.city, listing.state].filter(Boolean).join(', ')}
                    </span>
                  </div>
                )}
              </div>
              <div className="text-right">
                <div className="text-2xl font-bold" style={{ color: 'var(--teal-600)' }}>
                  {listing.price ? `$${listing.price.toLocaleString()}` : 'TBD'}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                  {listing.listing_type === 'for_rent' ? 'Per Month' : 'One Time'}
                </div>
              </div>
            </div>
          </div>

          {/* Quick Stats */}
          <div className="grid grid-cols-4 gap-4">
            {[
              { icon: Bed, value: listing.bedrooms, label: 'Bedrooms' },
              { icon: Bath, value: listing.bathrooms, label: 'Bathrooms' },
              { icon: Square, value: listing.area_sqft?.toLocaleString(), label: 'Area (sqft)' },
              { icon: Car, value: listing.parking, label: 'Parking' },
            ].filter(s => s.value != null).map((stat) => {
              const Icon = stat.icon
              return (
                <div key={stat.label} className="card-surface p-4 text-center">
                  <Icon className="w-6 h-6 mx-auto mb-2" style={{ color: 'var(--teal-600)' }} />
                  <div className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>{stat.value}</div>
                  <div className="text-[10px] uppercase tracking-wider mt-0.5" style={{ color: 'var(--text-3)' }}>{stat.label}</div>
                </div>
              )
            })}
          </div>

          {/* Description */}
          {listing.description && (
            <div className="card-surface p-5">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>Description</h3>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{listing.description}</p>
            </div>
          )}

          {/* Features */}
          {listing.features && listing.features.length > 0 && (
            <div className="card-surface p-5">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>Features</h3>
              <div className="flex flex-wrap gap-2">
                {listing.features.map((feature) => (
                  <span
                    key={feature}
                    className="text-[12px] px-3 py-1.5 rounded-lg font-medium"
                    style={{ background: 'var(--teal-50)', color: 'var(--teal-700)', border: '1px solid var(--teal-200)' }}
                  >
                    {feature}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Sidebar */}
        <div className="space-y-4">
          {/* Listing Status */}
          <div className="card-surface p-5">
            <h3 className="text-[13px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>Listing Status</h3>
            <div className="space-y-2">
              {LISTING_STATUSES.map((status) => (
                <button
                  key={status.value}
                  disabled={!canEdit || Boolean(pending)}
                  aria-busy={pending === status.value}
                  onClick={() => void updateListing({ status: status.value }, status.value, 'Status updated')}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-all text-left ${
                    listing.status === status.value
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'hover:bg-[var(--bg-subtle)] text-[var(--text-2)]'
                  }`}
                >
                  <div className={`w-3 h-3 rounded-full border-2 flex items-center justify-center ${
                    listing.status === status.value ? 'border-emerald-500 bg-emerald-500' : 'border-slate-300'
                  }`}>
                    {listing.status === status.value && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>
                  {status.label}
                  {pending === status.value && <Loader2 className="ml-auto size-3.5 motion-safe:animate-spin" />}
                </button>
              ))}
            </div>
          </div>

          {/* Visible to AI Agent */}
          <div className="card-surface p-5">
            <div className="flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>Visible to AI Agent</h3>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-3)' }}>
                  When active, the AI uses this listing when answering client calls
                </p>
              </div>
              <button
                disabled={!canEdit || Boolean(pending)}
                aria-label="Visible to AI Agent"
                aria-busy={pending === 'visibility'}
                onClick={() => void updateListing(
                  { is_visible_to_ai: !listing.is_visible_to_ai },
                  'visibility',
                  listing.is_visible_to_ai ? 'Hidden from AI' : 'Visible to AI'
                )}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                    listing.is_visible_to_ai ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className="absolute h-4 w-4 rounded-full bg-white shadow-md transition-all duration-200"
                  style={{
                    left: listing.is_visible_to_ai ? 'calc(100% - 20px)' : '2px',
                  }}
                />
                {pending === 'visibility' && <Loader2 className="absolute inset-x-0 mx-auto size-3.5 text-foreground motion-safe:animate-spin" />}
              </button>
            </div>
          </div>

          {/* Property Details */}
          <div className="card-surface p-5">
            <h3 className="text-[13px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>Property Details</h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Type</span>
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>{propertyLabel}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Listing</span>
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>{listingLabel}</span>
              </div>
              {listing.year_built && (
                <div className="flex items-center justify-between">
                  <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Year Built</span>
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>{listing.year_built}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Listed</span>
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>
                  {new Date(listing.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Listing ID</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono" style={{ color: 'var(--text-1)' }}>{listing.id.slice(0, 8)}...</span>
                  <button onClick={copyId} className="p-1 rounded hover:bg-[var(--bg-subtle)] transition-colors">
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" style={{ color: 'var(--text-4)' }} />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* AI Agent */}
          <div className="card-surface p-5">
            <h3 className="text-[13px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>AI Agent</h3>
            <p className="text-[12px] mb-3" style={{ color: 'var(--text-3)' }}>
              Assign a dedicated AI agent to handle inquiries about this listing. If no agent is assigned, the default agent will respond.
            </p>
            <select
              disabled={!canEdit || Boolean(pending)}
              aria-busy={pending === 'agent'}
              value={listing.agent_id || ''}
              onChange={(event) => void updateListing({ agent_id: event.target.value || null }, 'agent', 'Agent assigned')}
              className="w-full px-3 py-2.5 rounded-lg text-[13px] border outline-none transition-all"
              style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-1)', background: 'var(--bg-surface)' }}
            >
              <option value="">Default Agent</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
            </select>
            <p className="text-[11px] mt-2" style={{ color: 'var(--text-4)' }}>
              {pending === 'agent' ? 'Assigning agent…' : listing.is_visible_to_ai
                ? 'This listing is visible to AI. When clients ask about properties, the AI will include it in responses.'
                : 'This listing is hidden from AI. It will not be included in AI responses.'}
            </p>
          </div>

          {/* Virtual Tour */}
          {listing.virtual_tour_url && (
            <div className="card-surface p-5">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>Virtual Tour</h3>
              <a
                href={listing.virtual_tour_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-[13px] font-medium hover:underline"
                style={{ color: 'var(--teal-600)' }}
              >
                <Globe className="w-4 h-4" />
                Open Virtual Tour
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
