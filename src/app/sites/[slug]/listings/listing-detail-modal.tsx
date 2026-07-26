'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import {
  X, Bed, Bath, Square, MapPin, Building2, Car, Calendar,
  ChevronLeft, ChevronRight, ExternalLink, Check, ArrowRight,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { Business, Listing, Website } from '@/types'
import { type SiteTheme, getSiteTheme, formatPrice } from '@/components/site/theme'
import { Eyebrow } from '@/components/site/primitives'
import PhotoLightbox from '@/app/(dashboard)/admin/listings/photo-lightbox'

interface Props {
  listingId: string
  slug: string
  website: Website | null
  business: Business | null
  onClose: () => void
}

export default function ListingDetailModal({ listingId, slug, website, business, onClose }: Props) {
  const [listing, setListing] = useState<Listing | null>(null)
  const [loading, setLoading] = useState(true)
  const [activePhoto, setActivePhoto] = useState(0)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  const theme = getSiteTheme(website)

  useEffect(() => {
    async function fetchListing() {
      const supabase = createClient()
      const { data: item } = await supabase.from('listings').select('*').eq('id', listingId).single()
      if (item) setListing(item as unknown as Listing)
      setLoading(false)
    }
    fetchListing()
  }, [listingId])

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

  const photos = listing?.photos && listing.photos.length > 0 ? listing.photos : []
  const hasPhotos = photos.length > 0
  const price = formatPrice(listing?.price ?? null, listing?.listing_type)
  const listingTypeLabel = listing?.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'
  const statusLabel = listing ? listing.status.charAt(0).toUpperCase() + listing.status.slice(1) : ''
  const address = listing ? [listing.street_address, listing.city, listing.state].filter(Boolean).join(', ') : ''

  const statChip = (Icon: typeof Bed, value: string) => (
    <span className="flex items-center gap-2 text-[12.5px]" style={{ color: theme.muted }}>
      <Icon className="h-4 w-4" strokeWidth={1.25} style={{ color: theme.accent }} /> {value}
    </span>
  )

  return (
    <div
      className="site-fade-in fixed inset-0 z-[9000] flex items-end justify-center sm:items-center sm:p-6"
      style={{ background: 'rgba(20,19,16,0.55)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={listing?.title || 'Property details'}
    >
      {lightboxIndex !== null && hasPhotos && (
        <PhotoLightbox photos={photos} initialIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} />
      )}
      <div
        ref={contentRef}
        className="site-fade-up relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden sm:max-h-[84vh]"
        style={{ background: theme.bg, border: `1px solid ${theme.hairline}`, borderRadius: '4px', boxShadow: '0 40px 100px -40px rgba(20,19,16,0.6)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center transition-colors duration-300"
          style={{ background: 'rgba(250,250,248,0.92)', borderRadius: '2px', color: '#1C1B19' }}
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>

        <div className="overflow-y-auto">
          {/* Gallery */}
          <div className="relative cursor-pointer" style={{ aspectRatio: '16/9', background: theme.raised }} onClick={() => hasPhotos && setLightboxIndex(activePhoto)}>
            {loading ? (
              <div className="flex h-full items-center justify-center text-[12px] uppercase tracking-[0.2em]" style={{ color: theme.faint }}>Loading…</div>
            ) : hasPhotos ? (
              <img src={photos[activePhoto]} alt={listing?.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center"><Building2 className="h-12 w-12" strokeWidth={1} style={{ color: theme.faint }} /></div>
            )}
            {hasPhotos && photos.length > 1 && (
              <>
                <button onClick={(e) => { e.stopPropagation(); setActivePhoto((p) => (p === 0 ? photos.length - 1 : p - 1)) }} aria-label="Previous photo" className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center" style={{ background: 'rgba(250,250,248,0.92)', borderRadius: '2px' }}>
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.5} style={{ color: '#1C1B19' }} />
                </button>
                <button onClick={(e) => { e.stopPropagation(); setActivePhoto((p) => (p === photos.length - 1 ? 0 : p + 1)) }} aria-label="Next photo" className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center" style={{ background: 'rgba(250,250,248,0.92)', borderRadius: '2px' }}>
                  <ChevronRight className="h-4 w-4" strokeWidth={1.5} style={{ color: '#1C1B19' }} />
                </button>
              </>
            )}
          </div>
          {hasPhotos && photos.length > 1 && (
            <div className="site-scroll-x flex gap-2 overflow-x-auto px-6 pt-4">
              {photos.map((photo, i) => (
                <button key={i} onClick={() => setActivePhoto(i)} aria-label={`Photo ${i + 1}`} className="h-14 w-20 shrink-0 overflow-hidden transition-opacity duration-300" style={{ borderRadius: '2px', opacity: i === activePhoto ? 1 : 0.45 }}>
                  <img src={photo} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {listing && (
            <div className="p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <Eyebrow theme={theme}>{listingTypeLabel}{listing.is_featured ? ' · Featured' : ''}</Eyebrow>
                  <h2 className="mt-3 text-[26px] font-medium leading-tight" style={{ fontFamily: theme.serifStack, color: theme.text }}>{listing.title}</h2>
                  {address && (
                    <p className="mt-2 flex items-center gap-1.5 text-[12.5px]" style={{ color: theme.muted }}>
                      <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} style={{ color: theme.accent }} /> {address}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-[26px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>{price}</div>
                  <div className="mt-1 text-[10px] uppercase tracking-[0.2em]" style={{ color: theme.faint }}>{statusLabel}</div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-3 py-5" style={{ borderTop: `1px solid ${theme.hairline}`, borderBottom: `1px solid ${theme.hairline}` }}>
                {listing.bedrooms != null && statChip(Bed, `${listing.bedrooms} Bedrooms`)}
                {listing.bathrooms != null && statChip(Bath, `${listing.bathrooms} Bathrooms`)}
                {listing.area_sqft != null && statChip(Square, `${listing.area_sqft.toLocaleString()} sqft`)}
                {listing.parking != null && statChip(Car, `${listing.parking} Parking`)}
                {listing.year_built != null && statChip(Calendar, `Built ${listing.year_built}`)}
              </div>

              {listing.description && (
                <p className="mt-6 line-clamp-4 text-[14px] leading-[1.85]" style={{ color: theme.muted }}>{listing.description}</p>
              )}

              {listing.features && listing.features.length > 0 && (
                <ul className="mt-6 grid grid-cols-2 gap-x-8 gap-y-2.5">
                  {listing.features.slice(0, 8).map((f) => (
                    <li key={f} className="flex items-center gap-2.5 text-[13px]" style={{ color: theme.muted }}>
                      <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} style={{ color: theme.accent }} /> {f}
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href={`/sites/${slug}/listings/${listing.id}`}
                  onClick={onClose}
                  className="inline-flex items-center gap-2 px-6 py-3 text-[11px] font-medium uppercase tracking-[0.18em] transition-colors duration-300"
                  style={{ background: theme.dark ? '#F2EFE9' : '#1C1B19', color: theme.dark ? '#121110' : '#FAFAF8', borderRadius: '2px' }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = theme.accent; e.currentTarget.style.color = '#fff' }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = theme.dark ? '#F2EFE9' : '#1C1B19'; e.currentTarget.style.color = theme.dark ? '#121110' : '#FAFAF8' }}
                >
                  View full details <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
                {listing.virtual_tour_url && (
                  <a
                    href={listing.virtual_tour_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-6 py-3 text-[11px] font-medium uppercase tracking-[0.18em] transition-colors duration-300"
                    style={{ border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = theme.accent; e.currentTarget.style.color = theme.accent }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = theme.hairline; e.currentTarget.style.color = theme.text }}
                  >
                    Virtual tour <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </a>
                )}
                {business?.phone && (
                  <a href={`tel:${business.phone}`} className="site-link text-[11px] font-medium uppercase tracking-[0.18em]" style={{ color: theme.accent }}>
                    Or call {business.phone}
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
