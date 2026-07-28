'use client'

import { motion } from 'framer-motion'
import {
  X,
  MapPin,
  Bed,
  Bath,
  Square,
  Car,
  Calendar,
  Star,
  ExternalLink,
  Building2,
  Tag,
  Home,
  Power,
  PowerOff,
} from 'lucide-react'
import { type Listing, PROPERTY_TYPES, LISTING_TYPES, LISTING_STATUSES } from '@/types'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { formatPrice as formatCurrencyPrice } from '@/lib/utils'

interface ListingDetailModalProps {
  listing: Listing
  onClose: () => void
  onToggleActive: (listing: Listing) => void
}

export default function ListingDetailModal({ listing, onClose, onToggleActive }: ListingDetailModalProps) {
  const { currency } = useBusinessCurrency()
  const formatPrice = (price: number | null, listingType: string) => {
    if (!price) return 'Price TBD'
    const formatted = formatCurrencyPrice(price, currency)
    return listingType === 'for_rent' ? `${formatted}/mo` : formatted
  }

  const propertyLabel = PROPERTY_TYPES.find(t => t.value === listing.property_type)?.label || listing.property_type
  const listingLabel = LISTING_TYPES.find(t => t.value === listing.listing_type)?.label || listing.listing_type
  const statusLabel = LISTING_STATUSES.find(s => s.value === listing.status)?.label || listing.status

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.5)' }}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        transition={{ duration: 0.2 }}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl"
        style={{ background: 'var(--bg-surface)', border: '1px solid hsl(var(--divider))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Photo Gallery */}
        {listing.photos && listing.photos.length > 0 ? (
          <div className="relative">
            <div className="flex overflow-x-auto snap-x snap-mandatory gap-1" style={{ maxHeight: '320px' }}>
              {listing.photos.map((photo, i) => (
                <img
                  key={i}
                  src={photo}
                  alt={`${listing.title} - Photo ${i + 1}`}
                  className="w-full h-80 object-cover snap-center flex-shrink-0"
                />
              ))}
            </div>
            <div className="absolute top-3 left-3 flex items-center gap-2">
              <span className={`badge text-[10px] px-2.5 py-1 font-semibold ${
                listing.status === 'available' ? 'bg-emerald-500 text-white border-emerald-600' :
                listing.status === 'pending' ? 'bg-amber-500 text-white border-amber-600' :
                'bg-slate-500 text-white border-slate-600'
              }`}>
                {statusLabel}
              </span>
              {listing.is_featured && (
                <span className="badge text-[10px] px-2.5 py-1 font-semibold bg-amber-500 text-white border-amber-600">
                  <Star className="w-3 h-3" fill="currentColor" /> Featured
                </span>
              )}
            </div>
            <button
              onClick={onClose}
              className="absolute top-3 right-3 w-8 h-8 rounded-full flex items-center justify-center bg-black/40 hover:bg-black/60 text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            {listing.photos.length > 1 && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/50 text-white text-[11px] font-medium">
                1 / {listing.photos.length}
              </div>
            )}
          </div>
        ) : (
          <div className="h-48 flex items-center justify-center" style={{ background: 'var(--bg-subtle)' }}>
            <div className="text-center">
              <Building2 className="w-12 h-12 mx-auto mb-2" style={{ color: 'var(--text-4)' }} />
              <p className="text-[12px]" style={{ color: 'var(--text-4)' }}>No photos uploaded</p>
            </div>
          </div>
        )}

        <div className="p-6">
          {/* Header */}
          <div className="flex items-start justify-between mb-4">
            <div className="flex-1">
              <h2 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>{listing.title}</h2>
              {(listing.street_address || listing.city) && (
                <div className="flex items-center gap-1.5 mt-1">
                  <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--teal-600)' }} />
                  <span className="text-[13px]" style={{ color: 'var(--text-3)' }}>
                    {[listing.street_address, listing.city, listing.state, listing.zip].filter(Boolean).join(', ')}
                  </span>
                </div>
              )}
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold" style={{ color: 'var(--teal-600)' }}>
                {formatPrice(listing.price, listing.listing_type)}
              </div>
              <div className="text-[11px] font-medium mt-0.5" style={{ color: 'var(--text-3)' }}>{listingLabel}</div>
            </div>
          </div>

          {/* Quick Stats */}
          <div className="grid grid-cols-4 gap-3 mb-6">
            {listing.bedrooms != null && (
              <div className="p-3 rounded-xl text-center" style={{ background: 'var(--bg-subtle)' }}>
                <Bed className="w-5 h-5 mx-auto mb-1" style={{ color: 'var(--teal-600)' }} />
                <div className="text-lg font-bold" style={{ color: 'var(--text-1)' }}>{listing.bedrooms}</div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Beds</div>
              </div>
            )}
            {listing.bathrooms != null && (
              <div className="p-3 rounded-xl text-center" style={{ background: 'var(--bg-subtle)' }}>
                <Bath className="w-5 h-5 mx-auto mb-1" style={{ color: 'var(--teal-600)' }} />
                <div className="text-lg font-bold" style={{ color: 'var(--text-1)' }}>{listing.bathrooms}</div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Baths</div>
              </div>
            )}
            {listing.area_sqft != null && (
              <div className="p-3 rounded-xl text-center" style={{ background: 'var(--bg-subtle)' }}>
                <Square className="w-5 h-5 mx-auto mb-1" style={{ color: 'var(--teal-600)' }} />
                <div className="text-lg font-bold" style={{ color: 'var(--text-1)' }}>{listing.area_sqft.toLocaleString()}</div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Sqft</div>
              </div>
            )}
            {listing.parking != null && (
              <div className="p-3 rounded-xl text-center" style={{ background: 'var(--bg-subtle)' }}>
                <Car className="w-5 h-5 mx-auto mb-1" style={{ color: 'var(--teal-600)' }} />
                <div className="text-lg font-bold" style={{ color: 'var(--text-1)' }}>{listing.parking}</div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Parking</div>
              </div>
            )}
          </div>

          {/* Description */}
          {listing.description && (
            <div className="mb-6">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-3)' }}>Description</h3>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{listing.description}</p>
            </div>
          )}

          {/* Details Grid */}
          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="p-4 rounded-xl" style={{ background: 'var(--bg-subtle)' }}>
              <h3 className="text-[12px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>Property Details</h3>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Type</span>
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>{propertyLabel}</span>
                </div>
                {listing.year_built && (
                  <div className="flex items-center justify-between">
                    <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Year Built</span>
                    <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>{listing.year_built}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Status</span>
                  <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>{statusLabel}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>Active</span>
                  <span className={`text-[12px] font-medium ${listing.is_active ? 'text-green-600' : 'text-red-500'}`}>
                    {listing.is_active ? 'Yes' : 'No'}
                  </span>
                </div>
              </div>
            </div>

            {listing.features && listing.features.length > 0 && (
              <div className="p-4 rounded-xl" style={{ background: 'var(--bg-subtle)' }}>
                <h3 className="text-[12px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-3)' }}>Features</h3>
                <div className="flex flex-wrap gap-1.5">
                  {listing.features.map((feature) => (
                    <span
                      key={feature}
                      className="text-[10px] px-2 py-1 rounded-md font-medium"
                      style={{ background: 'var(--teal-50)', color: 'var(--teal-700)', border: '1px solid var(--teal-200)' }}
                    >
                      {feature}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-3 pt-4 border-t" style={{ borderColor: 'hsl(var(--divider))' }}>
            <button
              onClick={() => onToggleActive(listing)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium transition-all ${
                listing.is_active
                  ? 'bg-red-50 text-red-600 hover:bg-red-100 border border-red-200'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
              }`}
            >
              {listing.is_active ? (
                <>
                  <PowerOff className="w-4 h-4" />
                  Deactivate
                </>
              ) : (
                <>
                  <Power className="w-4 h-4" />
                  Activate
                </>
              )}
            </button>
            {listing.virtual_tour_url && (
              <a
                href={listing.virtual_tour_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium btn-secondary"
              >
                <ExternalLink className="w-4 h-4" />
                Virtual Tour
              </a>
            )}
            <div className="flex-1" />
            <button onClick={onClose} className="btn-secondary">
              Close
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  )
}
