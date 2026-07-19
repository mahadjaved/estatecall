'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus,
  Building2,
  Search,
  X,
  Loader2,
  Trash2,
  ExternalLink,
  Eye,
  Pencil,
  Star,
  Upload,
  MapPin,
  Bed,
  Bath,
  Square,
  ChevronDown,
  Power,
  PowerOff,
  ArrowUpDown,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { listingSchema, type ListingFormData } from '@/validations'
import {
  PROPERTY_TYPES,
  LISTING_TYPES,
  LISTING_STATUSES,
  AVAILABLE_FEATURES,
  type Listing,
  type PropertyType,
  type ListingStatus,
} from '@/types'
import { addToast } from '@/lib/toast-store'
import ListingFormModal from './listing-form-modal'

const stats = [
  { label: 'TOTAL LISTINGS', key: 'total', color: 'var(--teal-600)' },
  { label: 'AVAILABLE', key: 'available', color: '#16a34a' },
  { label: 'PENDING / ACTIVE', key: 'pending', color: '#f59e0b' },
  { label: 'SOLD / RENTED', key: 'sold', color: 'var(--teal-600)' },
]

export default function ListingsPage() {
  const router = useRouter()
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingListing, setEditingListing] = useState<Listing | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<ListingStatus | 'all'>('all')
  const [typeFilter, setTypeFilter] = useState<PropertyType | 'all'>('all')
  const [businessId, setBusinessId] = useState<string | null>(null)
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  const fetchListings = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

    if (!business) {
      setLoading(false)
      return
    }

    setBusinessId(business.id)

    const { data: agentsData } = await supabase
      .from('agents')
      .select('id, name')
      .eq('business_id', business.id)
      .eq('is_active', true)

    setAgents(agentsData ?? [])

    const { data } = await supabase
      .from('listings')
      .select('*')
      .eq('business_id', business.id)
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: sortOrder === 'asc' })

    setListings(data ?? [])
    setLoading(false)
  }, [sortOrder])

  useEffect(() => {
    fetchListings()
  }, [fetchListings])

  const statCounts = {
    total: listings.length,
    available: listings.filter((l) => l.status === 'available').length,
    pending: listings.filter((l) => l.status === 'pending').length,
    sold: listings.filter((l) => l.status === 'sold' || l.status === 'rented').length,
  }

  const filteredListings = listings.filter((l) => {
    const matchesSearch = searchQuery === '' ||
      l.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.city?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.street_address?.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'all' || l.status === statusFilter
    const matchesType = typeFilter === 'all' || l.property_type === typeFilter
    return matchesSearch && matchesStatus && matchesType
  })

  const openCreate = () => {
    setEditingListing(null)
    setModalOpen(true)
  }

  const openEdit = (listing: Listing) => {
    setEditingListing(listing)
    setModalOpen(true)
  }

  const handleSaved = () => {
    setModalOpen(false)
    setEditingListing(null)
    fetchListings()
    addToast({ title: 'Listing saved', description: 'Your listing has been updated.', type: 'success', variant: 'full' })
  }

  const deleteListing = async (id: string) => {
    const supabase = createClient()
    await supabase.from('listings').delete().eq('id', id)
    fetchListings()
    addToast({ title: 'Listing deleted', type: 'success', variant: 'compact' })
  }

  const toggleFeatured = async (listing: Listing) => {
    const supabase = createClient()
    await supabase.from('listings').update({ is_featured: !listing.is_featured }).eq('id', listing.id)
    fetchListings()
    addToast({ title: listing.is_featured ? 'Removed from featured' : 'Marked as featured', type: 'success', variant: 'compact' })
  }

  const toggleActive = async (listing: Listing) => {
    const supabase = createClient()
    await supabase.from('listings').update({ is_active: !listing.is_active }).eq('id', listing.id)
    fetchListings()
    addToast({ title: listing.is_active ? 'Listing deactivated' : 'Listing activated', type: 'success', variant: 'compact' })
  }

  const formatPrice = (price: number | null, listingType: string) => {
    if (!price) return 'Price TBD'
    const formatted = price.toLocaleString()
    return listingType === 'for_rent' ? `$${formatted}/mo` : `$${formatted}`
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
            <Building2 className="w-5 h-5" style={{ color: 'var(--teal-600)' }} />
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Property Listings</h1>
            <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>Manage your property portfolio</p>
          </div>
        </div>
        <button onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" />
          Add Listing
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {stats.map((s) => (
          <div key={s.key} className="card-surface p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-3)' }}>
              {s.label}
            </div>
            <div className="text-2xl font-bold" style={{ color: s.color }}>
              {loading ? '-' : statCounts[s.key as keyof typeof statCounts]}
            </div>
          </div>
        ))}
      </div>

      <div className="card-surface p-4">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex items-center gap-2 flex-1 px-3 py-2 rounded-lg border" style={{ borderColor: 'var(--border)' }}>
            <Search className="w-4 h-4" style={{ color: 'var(--text-4)' }} />
            <input
              className="flex-1 text-[13px] bg-transparent outline-none"
              placeholder="Search title, address or city..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ color: 'var(--text-1)' }}
            />
          </div>
          <div className="relative">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ListingStatus | 'all')}
              className="appearance-none text-[13px] px-3 py-2 pr-8 rounded-lg border cursor-pointer outline-none"
              style={{ borderColor: 'var(--border)', color: 'var(--text-2)', background: 'var(--bg-surface)' }}
            >
              <option value="all">All Statuses</option>
              {LISTING_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none" style={{ color: 'var(--text-4)' }} />
          </div>
          <div className="relative">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as PropertyType | 'all')}
              className="appearance-none text-[13px] px-3 py-2 pr-8 rounded-lg border cursor-pointer outline-none"
              style={{ borderColor: 'var(--border)', color: 'var(--text-2)', background: 'var(--bg-surface)' }}
            >
              <option value="all">All Types</option>
              {PROPERTY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none" style={{ color: 'var(--text-4)' }} />
          </div>
          <div className="relative">
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'asc' | 'desc')}
              className="appearance-none text-[13px] px-3 py-2 pr-8 rounded-lg border cursor-pointer outline-none"
              style={{ borderColor: 'var(--border)', color: 'var(--text-2)', background: 'var(--bg-surface)' }}
            >
              <option value="desc">Newest First</option>
              <option value="asc">Oldest First</option>
            </select>
            <ArrowUpDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none" style={{ color: 'var(--text-4)' }} />
          </div>
        </div>

        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
            <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>Property Listings</span>
            <span className="text-[12px]" style={{ color: 'var(--text-4)' }}>
              {filteredListings.length} listings
            </span>
          </div>
        </div>

        <div className="space-y-3">
          {loading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 p-4 rounded-xl border" style={{ borderColor: 'var(--border)' }}>
                <div className="w-20 h-16 rounded-lg shimmer-bg" />
                <div className="flex-1 space-y-2">
                  <div className="w-48 h-4 rounded shimmer-bg" />
                  <div className="w-32 h-3 rounded shimmer-bg" />
                </div>
                <div className="w-20 h-6 rounded shimmer-bg" />
              </div>
            ))
          ) : filteredListings.length === 0 ? (
            <div className="py-12 text-center">
              <Building2 className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
              <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>
                {searchQuery || statusFilter !== 'all' || typeFilter !== 'all' ? 'No listings match your filters' : 'No listings yet'}
              </p>
              <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>
                {searchQuery || statusFilter !== 'all' || typeFilter !== 'all' ? 'Try adjusting your search' : 'Add your first property listing'}
              </p>
            </div>
          ) : (
            filteredListings.map((listing) => (
              <div
                key={listing.id}
                className="flex items-center gap-4 p-4 rounded-xl border hover:shadow-sm transition-all"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-surface)' }}
              >
                <div className="w-20 h-16 rounded-lg overflow-hidden flex-shrink-0" style={{ background: 'var(--teal-50)' }}>
                  {listing.photos?.[0] ? (
                    <img src={listing.photos[0]} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Building2 className="w-6 h-6" style={{ color: 'var(--teal-300)' }} />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-1)' }}>
                      {listing.title}
                    </span>
                    {listing.is_featured && (
                      <Star className="w-3.5 h-3.5 flex-shrink-0" style={{ color: '#f59e0b' }} fill="#f59e0b" />
                    )}
                  </div>
                  {(listing.street_address || listing.city) && (
                    <div className="flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3 flex-shrink-0" style={{ color: 'var(--text-4)' }} />
                      <span className="text-[11px] truncate" style={{ color: 'var(--text-4)' }}>
                        {[listing.street_address, listing.city, listing.state].filter(Boolean).join(', ')}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-3 mt-1.5">
                    {listing.bedrooms != null && (
                      <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-3)' }}>
                        <Bed className="w-3 h-3" />{listing.bedrooms}
                      </span>
                    )}
                    {listing.bathrooms != null && (
                      <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-3)' }}>
                        <Bath className="w-3 h-3" />{listing.bathrooms}
                      </span>
                    )}
                    {listing.area_sqft != null && (
                      <span className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-3)' }}>
                        <Square className="w-3 h-3" />{listing.area_sqft.toLocaleString()} sqft
                      </span>
                    )}
                    <span className="badge text-[10px] px-2 py-0.5">
                      {PROPERTY_TYPES.find((t) => t.value === listing.property_type)?.label}
                    </span>
                  </div>
                </div>

                <div className="text-right flex-shrink-0">
                  <div className="text-[15px] font-bold" style={{ color: 'var(--teal-600)' }}>
                    {formatPrice(listing.price, listing.listing_type)}
                  </div>
                  <span className={`badge text-[10px] mt-1 ${
                    listing.status === 'available' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                    listing.status === 'pending' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                    'bg-slate-50 text-slate-600 border-slate-200'
                  }`}>
                    {LISTING_STATUSES.find((s) => s.value === listing.status)?.label}
                  </span>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => router.push(`/dashboard/listings/${listing.id}`)} className="p-1.5 rounded-lg hover:bg-[var(--bg-raised)] transition-colors" title="View details">
                    <Eye className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
                  </button>
                  <button onClick={() => toggleFeatured(listing)} className="p-1.5 rounded-lg hover:bg-[var(--bg-raised)] transition-colors" title="Toggle featured">
                    <Star className="w-4 h-4" style={{ color: listing.is_featured ? '#f59e0b' : 'var(--text-4)' }} fill={listing.is_featured ? '#f59e0b' : 'none'} />
                  </button>
                  <button
                    onClick={() => toggleActive(listing)}
                    className="p-1.5 rounded-lg hover:bg-[var(--bg-raised)] transition-colors"
                    title={listing.is_active ? 'Deactivate listing' : 'Activate listing'}
                  >
                    {listing.is_active ? (
                      <PowerOff className="w-4 h-4 text-red-400" />
                    ) : (
                      <Power className="w-4 h-4 text-green-500" />
                    )}
                  </button>
                  <button onClick={() => openEdit(listing)} className="p-1.5 rounded-lg hover:bg-[var(--bg-raised)] transition-colors" title="Edit">
                    <Pencil className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                  </button>
                  <button onClick={() => deleteListing(listing.id)} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors" title="Delete">
                    <Trash2 className="w-4 h-4 text-red-400" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <AnimatePresence>
        {modalOpen && (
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
