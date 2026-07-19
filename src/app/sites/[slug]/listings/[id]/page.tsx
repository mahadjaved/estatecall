'use client'

import { useEffect, useState, useRef } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import {
  ArrowLeft, Bed, Bath, Square, MapPin, Star, Phone, Building2,
  Car, Calendar, ChevronLeft, ChevronRight, ExternalLink, Loader2,
  Mail, MessageCircle,
} from 'lucide-react'
import type { Business, Listing, Website } from '@/types'
import ChatWidget from '../../chat-widget'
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

export default function ListingDetailPage() {
  const params = useParams()
  const slug = params.slug as string
  const id = params.id as string
  const [business, setBusiness] = useState<Business | null>(null)
  const [website, setWebsite] = useState<Website | null>(null)
  const [listing, setListing] = useState<Listing | null>(null)
  const [similarListings, setSimilarListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [activePhoto, setActivePhoto] = useState(0)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const chatWidgetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    async function fetchData() {
      const supabase = createClient()
      const { data: biz } = await supabase.from('businesses').select('*').eq('slug', slug).single()
      if (biz) {
        setBusiness(biz)
        const { data: site } = await supabase.from('websites').select('*').eq('business_id', biz.id).single()
        if (site) setWebsite(site as unknown as Website)
        const { data: item } = await supabase.from('listings').select('*').eq('id', id).single()
        if (item) {
          setListing(item as unknown as Listing)
          const { data: similar } = await supabase
            .from('listings')
            .select('*')
            .eq('business_id', biz.id)
            .eq('is_active', true)
            .neq('id', id)
            .order('created_at', { ascending: false })
            .limit(3)
          setSimilarListings((similar ?? []) as Listing[])
        }
      }
      setLoading(false)
    }
    fetchData()
  }, [slug, id])

  useEffect(() => {
    if (website?.font) {
      const fid = `font-${website.font}`
      if (!document.getElementById(fid)) {
        const link = document.createElement('link')
        link.id = fid
        link.rel = 'stylesheet'
        link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(website.font)}:wght@400;500;600;700&display=swap`
        document.head.appendChild(link)
      }
    }
  }, [website?.font])

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#faf9f7' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: '#1a3a2a' }} />
      </div>
    )
  }

  if (!business || !listing) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#faf9f7' }}>
        <div className="text-center">
          <Building2 className="w-12 h-12 mx-auto mb-3" style={{ color: '#ccc' }} />
          <p className="text-[15px] font-medium mb-3" style={{ color: '#333' }}>Listing not found</p>
          <Link href={`/sites/${slug}/listings`} className="text-[13px] font-semibold" style={{ color: '#16a34a' }}>
            Back to Listings
          </Link>
        </div>
      </div>
    )
  }

  const w = website
  const p = w?.primary_color || '#1a3a2a'
  const s = w?.secondary_color || '#16a34a'
  const font = w?.font || 'Inter'
  const template = w?.template || 'clarity'
  const isPulse = template === 'pulse'
  const isSerenity = template === 'serenity'
  const bg = isPulse ? darkenLocal(p, 180) : isSerenity ? lightenLocal(p, 230) : lightenLocal(p, 235)
  const textColor = isPulse ? '#ffffff' : darkenLocal(p, 160)
  const cardBg = isPulse ? darkenLocal(p, 140) : isSerenity ? lightenLocal(p, 240) : '#ffffff'
  const mutedColor = isPulse ? '#aaaaaa' : '#666666'
  const borderColor = isPulse ? '#333' : '#e5e5e5'

  const photos = listing.photos && listing.photos.length > 0 ? listing.photos : []
  const hasPhotos = photos.length > 0

  const propertyTypeLabel = listing.property_type.charAt(0).toUpperCase() + listing.property_type.slice(1)
  const listingTypeLabel = listing.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'
  const statusLabel = listing.status.charAt(0).toUpperCase() + listing.status.slice(1)

  const addressParts = [listing.street_address, listing.city, listing.state, listing.zip].filter(Boolean)
  const fullAddress = addressParts.join(', ')

  const scrollToChat = () => {
    chatWidgetRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="min-h-screen" style={{ background: bg, fontFamily: font }}>
      {lightboxIndex !== null && photos.length > 0 && (
        <PhotoLightbox photos={photos} initialIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} />
      )}
      <header className="flex items-center justify-between px-8 py-4" style={{ background: 'transparent' }}>
        <div className="flex items-center gap-2">
          {w?.logo_url ? (
            <img src={w.logo_url} alt="Logo" className="w-8 h-8 rounded-full object-cover" />
          ) : (
            <div className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: s }}>
              <Star className="w-4 h-4 text-white" fill="white" />
            </div>
          )}
          <span className="text-[17px] font-bold" style={{ color: textColor }}>{w?.site_title || business.name}</span>
        </div>
        <nav className="hidden md:flex items-center gap-8">
          <Link href={`/sites/${slug}`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>Home</Link>
          {['Services', 'About', 'Team', 'Reviews'].map((item) => (
            <Link key={item} href={`/sites/${slug}#${item.toLowerCase()}`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>{item}</Link>
          ))}
          <Link href={`/sites/${slug}/listings`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>Listings</Link>
          <Link href={`/sites/${slug}/portal`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>My Appointments</Link>
        </nav>
        <a href={`tel:${business.phone || ''}`} className="hidden sm:flex items-center gap-2 text-[13px] font-semibold px-4 py-2 rounded-full transition-colors hover:shadow-md" style={{ background: p, color: '#fff' }}>
          <Phone className="w-3.5 h-3.5" /> {business.phone || 'Contact'}
        </a>
      </header>

      <div className="max-w-6xl mx-auto px-4 pb-16">
        <Link href={`/sites/${slug}/listings`} className="inline-flex items-center gap-1.5 text-[13px] font-medium mb-6 hover:opacity-70 transition-opacity" style={{ color: s }}>
          <ArrowLeft className="w-4 h-4" /> Back to Listings
        </Link>

        <div className="rounded-2xl overflow-hidden mb-8" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
          {hasPhotos ? (
            <div>
              <div className="relative w-full cursor-pointer" style={{ height: '480px' }} onClick={() => setLightboxIndex(activePhoto)}>
                <img
                  src={photos[activePhoto]}
                  alt={listing.title}
                  className="w-full h-full object-cover hover:opacity-95 transition-opacity"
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
                <div className="absolute top-4 right-4">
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
                      onClick={(e) => { e.stopPropagation(); setLightboxIndex(i) }}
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
            <div className="relative w-full flex items-center justify-center" style={{ height: '420px', background: gradients[0] }}>
              <Building2 className="w-24 h-24 text-white/10" />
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
              <div className="absolute top-4 right-4">
                <span className="px-3 py-1 rounded-full text-[11px] font-semibold" style={{ background: 'rgba(255,255,255,0.92)', color: '#333' }}>
                  {statusLabel}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
                <h1 className="text-3xl md:text-4xl font-bold leading-tight" style={{ color: textColor }}>{listing.title}</h1>
                <div className="text-right shrink-0">
                  <p className="text-3xl md:text-4xl font-bold" style={{ color: p }}>
                    {listing.price ? `$${listing.price.toLocaleString()}` : 'TBD'}
                    {listing.listing_type === 'for_rent' && <span className="text-lg font-normal">/mo</span>}
                  </p>
                </div>
              </div>
              {fullAddress && (
                <div className="flex items-center gap-1.5 mb-4">
                  <MapPin className="w-4 h-4 shrink-0" style={{ color: s }} />
                  <span className="text-[14px]" style={{ color: mutedColor }}>{fullAddress}</span>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <span className="px-3 py-1 rounded-full text-[11px] font-semibold" style={{ background: `${s}18`, color: s }}>
                  {statusLabel}
                </span>
                <span className="px-3 py-1 rounded-full text-[11px] font-semibold" style={{ background: listing.listing_type === 'for_sale' ? 'rgba(5,150,105,0.12)' : 'rgba(79,70,229,0.12)', color: listing.listing_type === 'for_sale' ? '#059669' : '#4f46e5' }}>
                  {listingTypeLabel}
                </span>
                {listing.is_featured && (
                  <span className="px-3 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1" style={{ background: 'rgba(245,158,11,0.12)', color: '#d97706' }}>
                    <Star className="w-3 h-3" fill="currentColor" /> Featured
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {listing.bedrooms != null && (
                <div className="rounded-xl p-4 text-center" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                  <Bed className="w-5 h-5 mx-auto mb-1.5" style={{ color: s }} />
                  <p className="text-xl font-bold" style={{ color: textColor }}>{listing.bedrooms}</p>
                  <p className="text-[11px]" style={{ color: mutedColor }}>{listing.bedrooms === 1 ? 'Bedroom' : 'Bedrooms'}</p>
                </div>
              )}
              {listing.bathrooms != null && (
                <div className="rounded-xl p-4 text-center" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                  <Bath className="w-5 h-5 mx-auto mb-1.5" style={{ color: s }} />
                  <p className="text-xl font-bold" style={{ color: textColor }}>{listing.bathrooms}</p>
                  <p className="text-[11px]" style={{ color: mutedColor }}>{listing.bathrooms === 1 ? 'Bathroom' : 'Bathrooms'}</p>
                </div>
              )}
              {listing.area_sqft != null && (
                <div className="rounded-xl p-4 text-center" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                  <Square className="w-5 h-5 mx-auto mb-1.5" style={{ color: s }} />
                  <p className="text-xl font-bold" style={{ color: textColor }}>{listing.area_sqft.toLocaleString()}</p>
                  <p className="text-[11px]" style={{ color: mutedColor }}>Sq Ft</p>
                </div>
              )}
              {listing.parking != null && (
                <div className="rounded-xl p-4 text-center" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                  <Car className="w-5 h-5 mx-auto mb-1.5" style={{ color: s }} />
                  <p className="text-xl font-bold" style={{ color: textColor }}>{listing.parking}</p>
                  <p className="text-[11px]" style={{ color: mutedColor }}>{listing.parking === 1 ? 'Parking' : 'Parking'}</p>
                </div>
              )}
              {listing.year_built != null && (
                <div className="rounded-xl p-4 text-center" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                  <Calendar className="w-5 h-5 mx-auto mb-1.5" style={{ color: s }} />
                  <p className="text-xl font-bold" style={{ color: textColor }}>{listing.year_built}</p>
                  <p className="text-[11px]" style={{ color: mutedColor }}>Year Built</p>
                </div>
              )}
            </div>

            {listing.description && (
              <div className="rounded-xl p-6" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                <h2 className="text-[15px] font-bold mb-3" style={{ color: textColor }}>Description</h2>
                <p className="text-[14px] leading-relaxed whitespace-pre-line" style={{ color: mutedColor }}>{listing.description}</p>
              </div>
            )}

            {listing.features && listing.features.length > 0 && (
              <div className="rounded-xl p-6" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                <h2 className="text-[15px] font-bold mb-4" style={{ color: textColor }}>Features & Amenities</h2>
                <div className="flex flex-wrap gap-2">
                  {listing.features.map((f) => (
                    <span key={f} className="px-3 py-1.5 rounded-full text-[12px] font-medium" style={{ background: `${s}12`, color: s }}>
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl p-6" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
              <h2 className="text-[15px] font-bold mb-4" style={{ color: textColor }}>Property Details</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                  <span className="text-[13px]" style={{ color: mutedColor }}>Property Type</span>
                  <span className="text-[13px] font-semibold" style={{ color: textColor }}>{propertyTypeLabel}</span>
                </div>
                <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                  <span className="text-[13px]" style={{ color: mutedColor }}>Listing Type</span>
                  <span className="text-[13px] font-semibold" style={{ color: textColor }}>{listingTypeLabel}</span>
                </div>
                <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                  <span className="text-[13px]" style={{ color: mutedColor }}>Status</span>
                  <span className="text-[13px] font-semibold" style={{ color: textColor }}>{statusLabel}</span>
                </div>
                {listing.year_built != null && (
                  <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                    <span className="text-[13px]" style={{ color: mutedColor }}>Year Built</span>
                    <span className="text-[13px] font-semibold" style={{ color: textColor }}>{listing.year_built}</span>
                  </div>
                )}
                {listing.parking != null && (
                  <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                    <span className="text-[13px]" style={{ color: mutedColor }}>Parking</span>
                    <span className="text-[13px] font-semibold" style={{ color: textColor }}>{listing.parking} {listing.parking === 1 ? 'space' : 'spaces'}</span>
                  </div>
                )}
                {listing.virtual_tour_url && (
                  <div className="flex items-center justify-between py-2 border-b" style={{ borderColor }}>
                    <span className="text-[13px]" style={{ color: mutedColor }}>Virtual Tour</span>
                    <a
                      href={listing.virtual_tour_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[13px] font-semibold flex items-center gap-1 hover:underline"
                      style={{ color: s }}
                    >
                      View Tour <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded-xl p-6 sticky top-8" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
              <h2 className="text-[15px] font-bold mb-4" style={{ color: textColor }}>Contact Agent</h2>
              <div className="space-y-3 mb-5">
                {business.phone && (
                  <a href={`tel:${business.phone}`} className="flex items-center gap-3 p-3 rounded-lg transition-colors hover:opacity-80" style={{ background: `${p}08` }}>
                    <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `${p}15` }}>
                      <Phone className="w-4 h-4" style={{ color: p }} />
                    </div>
                    <div>
                      <p className="text-[11px] font-medium" style={{ color: mutedColor }}>Phone</p>
                      <p className="text-[13px] font-semibold" style={{ color: textColor }}>{business.phone}</p>
                    </div>
                  </a>
                )}
                {business.email && (
                  <a href={`mailto:${business.email}`} className="flex items-center gap-3 p-3 rounded-lg transition-colors hover:opacity-80" style={{ background: `${p}08` }}>
                    <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `${p}15` }}>
                      <Mail className="w-4 h-4" style={{ color: p }} />
                    </div>
                    <div>
                      <p className="text-[11px] font-medium" style={{ color: mutedColor }}>Email</p>
                      <p className="text-[13px] font-semibold" style={{ color: textColor }}>{business.email}</p>
                    </div>
                  </a>
                )}
              </div>
              <button
                onClick={scrollToChat}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[14px] font-semibold text-white transition-all hover:shadow-lg hover:opacity-90"
                style={{ background: p }}
              >
                <MessageCircle className="w-4 h-4" /> Schedule a Viewing
              </button>
            </div>
          </div>
        </div>

        {similarListings.length > 0 && (
          <div className="mt-16">
            <h2 className="text-[17px] font-bold mb-6" style={{ color: textColor }}>Similar Listings</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {similarListings.map((sl, i) => {
                const slAddress = [sl.street_address, sl.city, sl.state].filter(Boolean).join(', ')
                return (
                  <Link
                    key={sl.id}
                    href={`/sites/${slug}/listings/${sl.id}`}
                    className="rounded-xl overflow-hidden transition-all hover:shadow-xl group"
                    style={{ background: cardBg, border: `1px solid ${borderColor}` }}
                  >
                    <div className="relative h-44 w-full overflow-hidden" style={{ background: gradients[(i + 1) % gradients.length] }}>
                      {sl.photos && sl.photos.length > 0 ? (
                        <img src={sl.photos[0]} alt={sl.title} className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center transition-transform group-hover:scale-105">
                          <Building2 className="w-14 h-14 text-white/15" />
                        </div>
                      )}
                      <div className="absolute top-3 left-3 flex gap-1.5">
                        {sl.is_featured && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style={{ background: 'rgba(245,158,11,0.9)' }}>Featured</span>
                        )}
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style={{ background: sl.listing_type === 'for_sale' ? 'rgba(5,150,105,0.9)' : 'rgba(79,70,229,0.9)' }}>
                          {sl.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'}
                        </span>
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="flex items-start justify-between mb-1.5">
                        <h3 className="text-[14px] font-bold leading-tight" style={{ color: textColor }}>{sl.title}</h3>
                        <span className="text-[15px] font-bold shrink-0 ml-2" style={{ color: p }}>
                          {sl.price ? `$${sl.price.toLocaleString()}` : 'TBD'}
                          {sl.listing_type === 'for_rent' && <span className="text-[11px] font-normal">/mo</span>}
                        </span>
                      </div>
                      {slAddress && (
                        <div className="flex items-center gap-1 mb-2.5">
                          <MapPin className="w-3 h-3 shrink-0" style={{ color: s }} />
                          <span className="text-[12px] truncate" style={{ color: mutedColor }}>{slAddress}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-3">
                        {sl.bedrooms != null && <span className="flex items-center gap-1 text-[12px]" style={{ color: textColor }}><Bed className="w-3.5 h-3.5" style={{ color: s }} />{sl.bedrooms}</span>}
                        {sl.bathrooms != null && <span className="flex items-center gap-1 text-[12px]" style={{ color: textColor }}><Bath className="w-3.5 h-3.5" style={{ color: s }} />{sl.bathrooms}</span>}
                        {sl.area_sqft != null && <span className="flex items-center gap-1 text-[12px]" style={{ color: textColor }}><Square className="w-3.5 h-3.5" style={{ color: s }} />{sl.area_sqft.toLocaleString()} sqft</span>}
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          </div>
        )}
      </div>

      <footer className="py-8 px-8 border-t" style={{ borderColor, background: 'transparent' }}>
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <span className="text-[12px]" style={{ color: mutedColor }}>Powered by EstateCall AI</span>
          <span className="text-[12px]" style={{ color: mutedColor }}>&copy; {new Date().getFullYear()} {w?.footer_text || 'All rights reserved'}</span>
        </div>
      </footer>

      <div ref={chatWidgetRef}>
        <ChatWidget businessName={business.name} businessSlug={slug} primaryColor={p} secondaryColor={s} isPulse={isPulse} cardBg={cardBg} textColor={textColor} font={font} />
      </div>
    </div>
  )
}
