'use client'

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, Bed, Bath, Square, MapPin, Star, Phone, Building2,
  Car, Calendar, ChevronLeft, ChevronRight, ExternalLink,
  Mail, MessageCircle,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { Business, Listing, Website } from '@/types'
import PhotoLightbox from '@/app/(dashboard)/dashboard/listings/photo-lightbox'

function hexToRgbLocal(hex: string) {
  const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return r ? { r: parseInt(r[1], 16), g: parseInt(r[2], 16), b: parseInt(r[3], 16) } : null
}
function lightenLocal(hex: string, amt: number) {
  const c = hexToRgbLocal(hex)
  return c ? `rgb(${Math.min(255, c.r + amt)},${Math.min(255, c.g + amt)},${Math.min(255, c.b + amt)})` : hex
}
function darkenLocal(hex: string, amt: number) {
  const c = hexToRgbLocal(hex)
  return c ? `rgb(${Math.max(0, c.r - amt)},${Math.max(0, c.g - amt)},${Math.max(0, c.b - amt)})` : hex
}

const gradients = [
  'linear-gradient(135deg, #2d5a3d 0%, #1a3a2a 100%)',
  'linear-gradient(135deg, #3b5998 0%, #1a3a5a 100%)',
  'linear-gradient(135deg, #8b5e3c 0%, #5a3a1a 100%)',
  'linear-gradient(135deg, #4a6741 0%, #2d4a2a 100%)',
]

interface Props {
  listingId: string
  slug: string
  website: Website | null
  business: Business | null
  onClose: () => void
}

export default function ListingDetailModal({ listingId, slug, website, business, onClose }: Props) {
  const [listing, setListing] = useState<Listing | null>(null)
  const [similarListings, setSimilarListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [activePhoto, setActivePhoto] = useState(0)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    async function fetchListing() {
      const supabase = createClient()
      const { data: item } = await supabase.from('listings').select('*').eq('id', listingId).single()
      if (item) {
        setListing(item as unknown as Listing)
        if (business) {
          const { data: similar } = await supabase
            .from('listings')
            .select('*')
            .eq('business_id', business.id)
            .eq('is_active', true)
            .neq('id', listingId)
            .order('created_at', { ascending: false })
            .limit(3)
          setSimilarListings((similar ?? []) as Listing[])
        }
      }
      setLoading(false)
    }
    fetchListing()
  }, [listingId, business])

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', handleKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const w = website
  const p = w?.primary_color || '#1a3a2a'
  const s = w?.secondary_color || '#16a34a'
  const font = w?.font || 'Inter'
  const template = w?.template || 'clarity'
  const isPulse = template === 'pulse'
  const textColor = isPulse ? '#ffffff' : darkenLocal(p, 160)
  const cardBg = isPulse ? darkenLocal(p, 140) : lightenLocal(p, 240)
  const mutedColor = isPulse ? '#aaaaaa' : '#666666'
  const borderColor = isPulse ? '#333' : '#e5e5e5'

  const photos = listing?.photos && listing.photos.length > 0 ? listing.photos : []
  const hasPhotos = photos.length > 0
  const propertyTypeLabel = listing ? listing.property_type.charAt(0).toUpperCase() + listing.property_type.slice(1) : ''
  const listingTypeLabel = listing?.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'
  const statusLabel = listing ? listing.status.charAt(0).toUpperCase() + listing.status.slice(1) : ''
  const addressParts = listing ? [listing.street_address, listing.city, listing.state, listing.zip].filter(Boolean) : []
  const fullAddress = addressParts.join(', ')

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[9998] bg-black/60 flex items-start justify-center overflow-y-auto"
        style={{ fontFamily: font }}
        onClick={onClose}
      >
        {lightboxIndex !== null && hasPhotos && (
          <PhotoLightbox photos={photos} initialIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} />
        )}

        <motion.div
          initial={{ opacity: 0, y: 30, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 30, scale: 0.97 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="relative w-full max-w-4xl my-8 mx-4 rounded-2xl overflow-hidden shadow-2xl"
          style={{ background: cardBg, border: `1px solid ${borderColor}` }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={onClose}
            className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full flex items-center justify-center transition-colors"
            style={{ background: 'rgba(0,0,0,0.5)' }}
          >
            <X className="w-5 h-5 text-white" />
          </button>

          {loading ? (
            <div className="h-96 flex items-center justify-center">
              <div className="w-8 h-8 border-2 rounded-full animate-spin" style={{ borderColor: p, borderTopColor: 'transparent' }} />
            </div>
          ) : !listing ? (
            <div className="h-64 flex items-center justify-center">
              <p style={{ color: mutedColor }}>Listing not found</p>
            </div>
          ) : (
            <div ref={contentRef}>
              {hasPhotos ? (
                <div>
                  <div className="relative w-full" style={{ height: '400px' }}>
                    <img
                      src={photos[activePhoto]}
                      alt={listing.title}
                      className="w-full h-full object-cover cursor-pointer"
                      onClick={() => setLightboxIndex(activePhoto)}
                    />
                    <div className="absolute top-4 left-4 flex gap-2">
                      {listing.is_featured && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-bold text-white flex items-center gap-1" style={{ background: 'rgba(245,158,11,0.9)' }}>
                          <Star className="w-3 h-3" fill="white" /> Featured
                        </span>
                      )}
                      <span className="px-3 py-1 rounded-full text-[11px] font-bold text-white" style={{ background: listing.listing_type === 'for_sale' ? 'rgba(5,150,105,0.9)' : 'rgba(79,70,229,0.9)' }}>
                        {listingTypeLabel}
                      </span>
                    </div>
                    <div className="absolute top-4 right-14">
                      <span className="px-3 py-1 rounded-full text-[11px] font-semibold" style={{ background: 'rgba(255,255,255,0.92)', color: '#333' }}>
                        {statusLabel}
                      </span>
                    </div>
                    {photos.length > 1 && (
                      <>
                        <button
                          onClick={() => setActivePhoto((prev) => (prev === 0 ? photos.length - 1 : prev - 1))}
                          className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center transition-all hover:scale-110"
                          style={{ background: 'rgba(255,255,255,0.9)', boxShadow: '0 2px 10px rgba(0,0,0,0.15)' }}
                        >
                          <ChevronLeft className="w-5 h-5" style={{ color: '#333' }} />
                        </button>
                        <button
                          onClick={() => setActivePhoto((prev) => (prev === photos.length - 1 ? 0 : prev + 1))}
                          className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center transition-all hover:scale-110"
                          style={{ background: 'rgba(255,255,255,0.9)', boxShadow: '0 2px 10px rgba(0,0,0,0.15)' }}
                        >
                          <ChevronRight className="w-5 h-5" style={{ color: '#333' }} />
                        </button>
                        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5">
                          {photos.map((_, i) => (
                            <button
                              key={i}
                              onClick={() => setActivePhoto(i)}
                              className="w-2 h-2 rounded-full transition-all"
                              style={{
                                background: i === activePhoto ? '#fff' : 'rgba(255,255,255,0.5)',
                                transform: i === activePhoto ? 'scale(1.3)' : 'scale(1)',
                              }}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  {photos.length > 1 && (
                    <div className="flex gap-2 p-3 overflow-x-auto">
                      {photos.map((photo, i) => (
                        <button
                          key={i}
                          onClick={() => setLightboxIndex(i)}
                          className="shrink-0 w-20 h-16 rounded-lg overflow-hidden transition-all hover:opacity-100"
                          style={{
                            border: i === activePhoto ? `2px solid ${p}` : '2px solid transparent',
                            opacity: i === activePhoto ? 1 : 0.7,
                          }}
                        >
                          <img src={photo} alt="" className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="relative w-full flex items-center justify-center" style={{ height: '320px', background: gradients[0] }}>
                  <Building2 className="w-20 h-20 text-white/10" />
                  <div className="absolute top-4 left-4 flex gap-2">
                    {listing.is_featured && (
                      <span className="px-3 py-1 rounded-full text-[11px] font-bold text-white flex items-center gap-1" style={{ background: 'rgba(245,158,11,0.9)' }}>
                        <Star className="w-3 h-3" fill="white" /> Featured
                      </span>
                    )}
                    <span className="px-3 py-1 rounded-full text-[11px] font-bold text-white" style={{ background: listing.listing_type === 'for_sale' ? 'rgba(5,150,105,0.9)' : 'rgba(79,70,229,0.9)' }}>
                      {listingTypeLabel}
                    </span>
                  </div>
                  <div className="absolute top-4 right-14">
                    <span className="px-3 py-1 rounded-full text-[11px] font-semibold" style={{ background: 'rgba(255,255,255,0.92)', color: '#333' }}>
                      {statusLabel}
                    </span>
                  </div>
                </div>
              )}

              <div className="p-6">
                <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
                  <div>
                    <h2 className="text-2xl font-bold leading-tight" style={{ color: textColor }}>{listing.title}</h2>
                    {fullAddress && (
                      <div className="flex items-center gap-1.5 mt-1.5">
                        <MapPin className="w-4 h-4 shrink-0" style={{ color: s }} />
                        <span className="text-[13px]" style={{ color: mutedColor }}>{fullAddress}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-2xl font-bold" style={{ color: p }}>
                      {listing.price ? `$${listing.price.toLocaleString()}` : 'TBD'}
                      {listing.listing_type === 'for_rent' && <span className="text-sm font-normal">/mo</span>}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mb-6">
                  {listing.bedrooms != null && (
                    <div className="rounded-xl p-3 text-center" style={{ background: `${cardBg}`, border: `1px solid ${borderColor}` }}>
                      <Bed className="w-5 h-5 mx-auto mb-1" style={{ color: s }} />
                      <p className="text-lg font-bold" style={{ color: textColor }}>{listing.bedrooms}</p>
                      <p className="text-[10px]" style={{ color: mutedColor }}>{listing.bedrooms === 1 ? 'Bedroom' : 'Bedrooms'}</p>
                    </div>
                  )}
                  {listing.bathrooms != null && (
                    <div className="rounded-xl p-3 text-center" style={{ background: `${cardBg}`, border: `1px solid ${borderColor}` }}>
                      <Bath className="w-5 h-5 mx-auto mb-1" style={{ color: s }} />
                      <p className="text-lg font-bold" style={{ color: textColor }}>{listing.bathrooms}</p>
                      <p className="text-[10px]" style={{ color: mutedColor }}>{listing.bathrooms === 1 ? 'Bathroom' : 'Bathrooms'}</p>
                    </div>
                  )}
                  {listing.area_sqft != null && (
                    <div className="rounded-xl p-3 text-center" style={{ background: `${cardBg}`, border: `1px solid ${borderColor}` }}>
                      <Square className="w-5 h-5 mx-auto mb-1" style={{ color: s }} />
                      <p className="text-lg font-bold" style={{ color: textColor }}>{listing.area_sqft.toLocaleString()}</p>
                      <p className="text-[10px]" style={{ color: mutedColor }}>Sq Ft</p>
                    </div>
                  )}
                  {listing.parking != null && (
                    <div className="rounded-xl p-3 text-center" style={{ background: `${cardBg}`, border: `1px solid ${borderColor}` }}>
                      <Car className="w-5 h-5 mx-auto mb-1" style={{ color: s }} />
                      <p className="text-lg font-bold" style={{ color: textColor }}>{listing.parking}</p>
                      <p className="text-[10px]" style={{ color: mutedColor }}>Parking</p>
                    </div>
                  )}
                  {listing.year_built != null && (
                    <div className="rounded-xl p-3 text-center" style={{ background: `${cardBg}`, border: `1px solid ${borderColor}` }}>
                      <Calendar className="w-5 h-5 mx-auto mb-1" style={{ color: s }} />
                      <p className="text-lg font-bold" style={{ color: textColor }}>{listing.year_built}</p>
                      <p className="text-[10px]" style={{ color: mutedColor }}>Year Built</p>
                    </div>
                  )}
                </div>

                {listing.description && (
                  <div className="mb-6">
                    <h3 className="text-[14px] font-bold mb-2" style={{ color: textColor }}>Description</h3>
                    <p className="text-[13px] leading-relaxed whitespace-pre-line" style={{ color: mutedColor }}>{listing.description}</p>
                  </div>
                )}

                {listing.features && listing.features.length > 0 && (
                  <div className="mb-6">
                    <h3 className="text-[14px] font-bold mb-3" style={{ color: textColor }}>Features & Amenities</h3>
                    <div className="flex flex-wrap gap-2">
                      {listing.features.map((f) => (
                        <span key={f} className="px-3 py-1.5 rounded-full text-[11px] font-medium" style={{ background: `${s}12`, color: s }}>
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4 mb-6">
                  <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                    <span className="text-[12px]" style={{ color: mutedColor }}>Property Type</span>
                    <span className="text-[12px] font-semibold" style={{ color: textColor }}>{propertyTypeLabel}</span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                    <span className="text-[12px]" style={{ color: mutedColor }}>Listing Type</span>
                    <span className="text-[12px] font-semibold" style={{ color: textColor }}>{listingTypeLabel}</span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                    <span className="text-[12px]" style={{ color: mutedColor }}>Status</span>
                    <span className="text-[12px] font-semibold" style={{ color: textColor }}>{statusLabel}</span>
                  </div>
                  {listing.virtual_tour_url && (
                    <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                      <span className="text-[12px]" style={{ color: mutedColor }}>Virtual Tour</span>
                      <a href={listing.virtual_tour_url} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold flex items-center gap-1 hover:underline" style={{ color: s }}>
                        View Tour <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3 p-4 rounded-xl" style={{ background: `${p}08` }}>
                  {business?.phone && (
                    <a href={`tel:${business.phone}`} className="flex items-center gap-2 text-[12px] font-medium hover:underline" style={{ color: textColor }}>
                      <Phone className="w-4 h-4" style={{ color: p }} /> {business.phone}
                    </a>
                  )}
                  {business?.email && (
                    <a href={`mailto:${business.email}`} className="flex items-center gap-2 text-[12px] font-medium hover:underline" style={{ color: textColor }}>
                      <Mail className="w-4 h-4" style={{ color: p }} /> {business.email}
                    </a>
                  )}
                </div>
              </div>

              {similarListings.length > 0 && (
                <div className="px-6 pb-6">
                  <h3 className="text-[14px] font-bold mb-4" style={{ color: textColor }}>Similar Listings</h3>
                  <div className="grid grid-cols-3 gap-3">
                    {similarListings.map((sl, i) => (
                      <button
                        key={sl.id}
                        onClick={() => { setListing(sl); setActivePhoto(0); setSimilarListings([]); contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' }) }}
                        className="rounded-xl overflow-hidden text-left transition-all hover:shadow-lg"
                        style={{ background: cardBg, border: `1px solid ${borderColor}` }}
                      >
                        <div className="h-24 w-full overflow-hidden" style={{ background: gradients[(i + 1) % gradients.length] }}>
                          {sl.photos && sl.photos.length > 0 ? (
                            <img src={sl.photos[0]} alt={sl.title} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center"><Building2 className="w-10 h-10 text-white/15" /></div>
                          )}
                        </div>
                        <div className="p-3">
                          <h4 className="text-[12px] font-bold truncate" style={{ color: textColor }}>{sl.title}</h4>
                          <p className="text-[13px] font-bold mt-0.5" style={{ color: p }}>
                            {sl.price ? `$${sl.price.toLocaleString()}` : 'TBD'}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}
