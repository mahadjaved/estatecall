'use client'

import { useEffect, useState, useRef } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import {
  ArrowLeft, Bed, Bath, Square, MapPin, Building2, Car, Calendar,
  ChevronLeft, ChevronRight, ExternalLink, Loader2, Mail, Phone, MessageCircle, Check, Expand,
} from 'lucide-react'
import type { Business, Listing, Website } from '@/types'
import { type SiteTheme, getSiteTheme, useSiteFonts, formatPrice } from '@/components/site/theme'
import { SiteStyles, Eyebrow, ListingCard, buttonStyle, buttonHoverHandlers } from '@/components/site/primitives'
import SiteHeader from '@/components/site/SiteHeader'
import SiteFooter from '@/components/site/SiteFooter'
import ChatWidget from '@/components/public-site/pages/chat-widget'
import PhotoLightbox from '@/app/(dashboard)/admin/listings/photo-lightbox'

function Stat({ theme, icon: Icon, label, value }: { theme: SiteTheme; icon: typeof Bed; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3.5 px-6 py-5">
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.25} style={{ color: theme.accent }} />
      <div>
        <div className="text-[15px] font-medium leading-tight" style={{ color: theme.text, fontFamily: theme.serifStack }}>{value}</div>
        <div className="mt-0.5 text-[10px] uppercase tracking-[0.18em]" style={{ color: theme.faint }}>{label}</div>
      </div>
    </div>
  )
}

function DetailRow({ theme, label, children }: { theme: SiteTheme; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3.5" style={{ borderBottom: `1px solid ${theme.hairline}` }}>
      <span className="text-[12px] uppercase tracking-[0.14em]" style={{ color: theme.faint }}>{label}</span>
      <span className="text-right text-[13.5px]" style={{ color: theme.text }}>{children}</span>
    </div>
  )
}

export default function ListingDetailPage({ businessId }: { businessId: string }) {
  const params = useParams()
  const id = params.id as string
  const [business, setBusiness] = useState<Business | null>(null)
  const slug = business?.slug ?? ''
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
      const { data: site } = await supabase.from('websites').select('*').eq('business_id', businessId).eq('is_primary', true).eq('is_published', true).maybeSingle()
      if (site) {
        setWebsite(site as unknown as Website)
        const { data: biz } = await supabase.from('businesses').select('*').eq('id', site.business_id).single()
        if (!biz) { setLoading(false); return }
        setBusiness(biz)
        const { data: item } = await supabase.from('listings').select('*').eq('id', id).eq('business_id', businessId).eq('is_active', true).single()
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
  }, [businessId, id])

  useEffect(() => {
    // reset gallery when navigating between properties
    setActivePhoto(0)
  }, [id])

  const theme = getSiteTheme(website)
  useSiteFonts(theme)

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: '#9A7B4F' }} strokeWidth={1.5} />
      </div>
    )
  }

  if (!business || !listing) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4" style={{ background: theme.bg }}>
        <Building2 className="h-10 w-10" strokeWidth={1} style={{ color: theme.faint }} />
        <p className="text-[22px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Listing not found</p>
        <Link href={`/listings`} className="site-link text-[11px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.accent }}>
          Back to properties
        </Link>
      </div>
    )
  }

  const photos = listing.photos && listing.photos.length > 0 ? listing.photos : []
  const hasPhotos = photos.length > 0
  const propertyTypeLabel = listing.property_type.charAt(0).toUpperCase() + listing.property_type.slice(1)
  const listingTypeLabel = listing.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'
  const statusLabel = listing.status.charAt(0).toUpperCase() + listing.status.slice(1)
  const fullAddress = [listing.street_address, listing.city, listing.state, listing.zip].filter(Boolean).join(', ')
  const price = formatPrice(listing.price, listing.listing_type)

  const openConcierge = () => {
    window.dispatchEvent(new Event('estatecall-open-chat'))
    chatWidgetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }

  const isEmbeddable = (url: string) => /youtube\.com|youtu\.be|vimeo\.com|kuula\.co|matterport\.com/i.test(url)

  return (
    <div className="site-page min-h-screen" style={{ background: theme.bg, fontFamily: theme.bodyStack, ['--site-accent' as string]: theme.accent, ['--site-accent-soft' as string]: theme.accentSoft, ['--site-faint' as string]: theme.faint } as React.CSSProperties}>
      <SiteStyles />
      {lightboxIndex !== null && hasPhotos && (
        <PhotoLightbox photos={photos} initialIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} />
      )}
      <SiteHeader theme={theme} business={business} website={website} slug={slug} solid />

      <div className="mx-auto max-w-7xl px-6 pb-24 pt-[116px] lg:px-10">
        <Link href={`/listings`} className="site-link inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em]" style={{ color: theme.muted }}>
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} /> All properties
        </Link>

        {/* Title row */}
        <div className="mt-8 flex flex-wrap items-end justify-between gap-6" style={{ borderBottom: `1px solid ${theme.hairline}`, paddingBottom: '28px' }}>
          <div>
            <div className="flex items-center gap-3">
              <Eyebrow theme={theme}>{listingTypeLabel}</Eyebrow>
              {listing.is_featured && <span className="text-[10px] uppercase tracking-[0.2em]" style={{ color: theme.accent }}>· Featured</span>}
            </div>
            <h1 className="mt-4 text-[36px] font-medium leading-[1.1] sm:text-[48px]" style={{ fontFamily: theme.serifStack, color: theme.text }}>
              {listing.title}
            </h1>
            {fullAddress && (
              <p className="mt-3 flex items-center gap-2 text-[13px]" style={{ color: theme.muted }}>
                <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} style={{ color: theme.accent }} />
                {fullAddress}
              </p>
            )}
          </div>
          <div className="text-right">
            <div className="text-[34px] font-medium leading-none sm:text-[40px]" style={{ fontFamily: theme.serifStack, color: theme.text }}>
              {price}
            </div>
            <div className="mt-2 inline-block px-3 py-1 text-[10px] uppercase tracking-[0.2em]" style={{ border: `1px solid ${theme.hairline}`, color: theme.muted, borderRadius: '2px' }}>
              {statusLabel}
            </div>
          </div>
        </div>

        {/* Gallery */}
        <div className="mt-10">
          <div
            className="site-img-zoom group relative cursor-pointer overflow-hidden"
            style={{ borderRadius: '2px', background: theme.raised, aspectRatio: '16/8.5' }}
            onClick={() => hasPhotos && setLightboxIndex(activePhoto)}
          >
            {hasPhotos ? (
              <img src={photos[activePhoto]} alt={`${listing.title} — photograph ${activePhoto + 1}`} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Building2 className="h-16 w-16" strokeWidth={1} style={{ color: theme.faint }} />
              </div>
            )}
            {hasPhotos && (
              <>
                <button
                  onClick={(e) => { e.stopPropagation(); setActivePhoto((p) => (p === 0 ? photos.length - 1 : p - 1)) }}
                  aria-label="Previous photo"
                  className="absolute left-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                  style={{ background: 'rgba(250,250,248,0.92)', borderRadius: '2px' }}
                >
                  <ChevronLeft className="h-5 w-5" strokeWidth={1.5} style={{ color: '#1C1B19' }} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); setActivePhoto((p) => (p === photos.length - 1 ? 0 : p + 1)) }}
                  aria-label="Next photo"
                  className="absolute right-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                  style={{ background: 'rgba(250,250,248,0.92)', borderRadius: '2px' }}
                >
                  <ChevronRight className="h-5 w-5" strokeWidth={1.5} style={{ color: '#1C1B19' }} />
                </button>
                <span className="absolute bottom-4 right-4 flex items-center gap-2 px-3 py-1.5 text-[10px] uppercase tracking-[0.16em]" style={{ background: 'rgba(20,19,16,0.75)', color: '#FAFAF8', borderRadius: '2px' }}>
                  <Expand className="h-3 w-3" strokeWidth={1.5} /> {activePhoto + 1} / {photos.length}
                </span>
              </>
            )}
          </div>
          {hasPhotos && photos.length > 1 && (
            <div className="site-scroll-x mt-3 flex gap-3 overflow-x-auto pb-1">
              {photos.map((photo, i) => (
                <button
                  key={i}
                  onClick={() => setActivePhoto(i)}
                  aria-label={`View photo ${i + 1}`}
                  className="h-[76px] w-[110px] shrink-0 overflow-hidden transition-opacity duration-300"
                  style={{ borderRadius: '2px', opacity: i === activePhoto ? 1 : 0.45, outline: i === activePhoto ? `1px solid ${theme.accent}` : 'none', outlineOffset: '2px' }}
                >
                  <img src={photo} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Key stats bar */}
        <div className="mt-10 grid grid-cols-2 divide-x sm:grid-cols-3 lg:grid-cols-5" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px', background: theme.surface, borderColor: theme.hairline }}>
          {listing.bedrooms != null && <Stat theme={theme} icon={Bed} label="Bedrooms" value={String(listing.bedrooms)} />}
          {listing.bathrooms != null && <Stat theme={theme} icon={Bath} label="Bathrooms" value={String(listing.bathrooms)} />}
          {listing.area_sqft != null && <Stat theme={theme} icon={Square} label="Interior" value={`${listing.area_sqft.toLocaleString()} sqft`} />}
          {listing.parking != null && <Stat theme={theme} icon={Car} label="Parking" value={String(listing.parking)} />}
          {listing.year_built != null && <Stat theme={theme} icon={Calendar} label="Built" value={String(listing.year_built)} />}
        </div>

        {/* Body */}
        <div className="mt-14 grid gap-14 lg:grid-cols-[1.7fr_1fr] lg:gap-20">
          <div className="min-w-0 space-y-14">
            {listing.description && (
              <section>
                <Eyebrow theme={theme}>The Residence</Eyebrow>
                <h2 className="mt-4 text-[28px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Overview</h2>
                <p className="mt-5 whitespace-pre-line text-[15px] leading-[1.95]" style={{ color: theme.muted }}>
                  {listing.description}
                </p>
              </section>
            )}

            {listing.features && listing.features.length > 0 && (
              <section>
                <Eyebrow theme={theme}>Amenities</Eyebrow>
                <h2 className="mt-4 text-[28px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Features</h2>
                <ul className="mt-6 grid grid-cols-1 gap-x-10 gap-y-3 sm:grid-cols-2">
                  {listing.features.map((f) => (
                    <li key={f} className="flex items-center gap-3 text-[14px]" style={{ color: theme.muted }}>
                      <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} style={{ color: theme.accent }} />
                      {f}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <Eyebrow theme={theme}>Particulars</Eyebrow>
              <h2 className="mt-4 text-[28px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Property details</h2>
              <div className="mt-6 grid gap-x-14 sm:grid-cols-2">
                <div>
                  <DetailRow theme={theme} label="Property type">{propertyTypeLabel}</DetailRow>
                  <DetailRow theme={theme} label="Offering">{listingTypeLabel}</DetailRow>
                  <DetailRow theme={theme} label="Status">{statusLabel}</DetailRow>
                </div>
                <div>
                  {listing.year_built != null && <DetailRow theme={theme} label="Year built">{listing.year_built}</DetailRow>}
                  {listing.parking != null && <DetailRow theme={theme} label="Parking">{listing.parking} {listing.parking === 1 ? 'space' : 'spaces'}</DetailRow>}
                  {listing.area_sqft != null && <DetailRow theme={theme} label="Interior">{listing.area_sqft.toLocaleString()} sqft</DetailRow>}
                  {listing.virtual_tour_url && (
                    <DetailRow theme={theme} label="Virtual tour">
                      <a href={listing.virtual_tour_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 transition-opacity hover:opacity-70" style={{ color: theme.accent }}>
                        View tour <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                      </a>
                    </DetailRow>
                  )}
                </div>
              </div>
            </section>

            {listing.virtual_tour_url && (
              <section>
                <Eyebrow theme={theme}>Immersive</Eyebrow>
                <h2 className="mt-4 text-[28px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Virtual tour</h2>
                <div className="mt-6 overflow-hidden" style={{ borderRadius: '2px', border: `1px solid ${theme.hairline}` }}>
                  {isEmbeddable(listing.virtual_tour_url) ? (
                    <iframe
                      title="Virtual tour"
                      src={listing.virtual_tour_url.replace('watch?v=', 'embed/')}
                      className="aspect-video w-full"
                      style={{ border: 0 }}
                      allowFullScreen
                      loading="lazy"
                    />
                  ) : (
                    <a
                      href={listing.virtual_tour_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-3 py-16 text-[12px] font-medium uppercase tracking-[0.2em] transition-colors duration-300"
                      style={{ color: theme.accent, background: theme.surface }}
                    >
                      Open virtual tour <ExternalLink className="h-4 w-4" strokeWidth={1.5} />
                    </a>
                  )}
                </div>
              </section>
            )}

            {fullAddress && (
              <section>
                <Eyebrow theme={theme}>Setting</Eyebrow>
                <h2 className="mt-4 text-[28px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>Location</h2>
                <div className="mt-6 overflow-hidden" style={{ borderRadius: '2px', border: `1px solid ${theme.hairline}` }}>
                  <iframe
                    title={`Map — ${fullAddress}`}
                    src={`https://maps.google.com/maps?q=${encodeURIComponent(fullAddress)}&z=15&output=embed`}
                    className="h-[360px] w-full"
                    style={{ border: 0, filter: theme.dark ? 'grayscale(0.4) invert(0.9) hue-rotate(180deg)' : 'grayscale(0.7) contrast(1.02)' }}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              </section>
            )}
          </div>

          {/* Agent / contact card */}
          <div>
            <div className="p-8 lg:sticky lg:top-28" style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
              <p className="text-[10px] font-medium uppercase tracking-[0.26em]" style={{ color: theme.accent }}>Private Enquiry</p>
              <h2 className="mt-3 text-[24px] font-medium leading-snug" style={{ fontFamily: theme.serifStack, color: theme.text }}>
                Arrange a viewing
              </h2>
              <p className="mt-3 text-[13px] leading-[1.75]" style={{ color: theme.muted }}>
                Our concierge is available around the clock to schedule a private showing at your convenience.
              </p>

              <div className="mt-7 space-y-px" style={{ borderTop: `1px solid ${theme.hairline}` }}>
                {business.phone && (
                  <a href={`tel:${business.phone}`} className="flex items-center gap-4 py-4 transition-opacity duration-300 hover:opacity-70" style={{ borderBottom: `1px solid ${theme.hairline}` }}>
                    <Phone className="h-4 w-4 shrink-0" strokeWidth={1.5} style={{ color: theme.accent }} />
                    <span>
                      <span className="block text-[10px] uppercase tracking-[0.18em]" style={{ color: theme.faint }}>Telephone</span>
                      <span className="text-[14px]" style={{ color: theme.text }}>{business.phone}</span>
                    </span>
                  </a>
                )}
                {business.email && (
                  <a href={`mailto:${business.email}`} className="flex items-center gap-4 py-4 transition-opacity duration-300 hover:opacity-70" style={{ borderBottom: `1px solid ${theme.hairline}` }}>
                    <Mail className="h-4 w-4 shrink-0" strokeWidth={1.5} style={{ color: theme.accent }} />
                    <span className="min-w-0">
                      <span className="block text-[10px] uppercase tracking-[0.18em]" style={{ color: theme.faint }}>Email</span>
                      <span className="truncate text-[14px]" style={{ color: theme.text }}>{business.email}</span>
                    </span>
                  </a>
                )}
              </div>

              <button onClick={openConcierge} className="mt-7 w-full" style={buttonStyle(theme, 'solid')} {...buttonHoverHandlers('solid', theme)}>
                <MessageCircle className="h-4 w-4" strokeWidth={1.5} /> Schedule with concierge
              </button>
              <Link href={`/chat`} className="mt-3 block w-full text-center" style={{ ...buttonStyle(theme, 'outline'), textDecoration: 'none' }} {...buttonHoverHandlers('outline', theme)}>
                Open full chat
              </Link>
            </div>
          </div>
        </div>

        {/* Similar listings */}
        {similarListings.length > 0 && (
          <div className="mt-24">
            <div className="mb-10 flex items-end justify-between gap-6" style={{ borderBottom: `1px solid ${theme.hairline}`, paddingBottom: '24px' }}>
              <h2 className="text-[30px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>You may also consider</h2>
              <Link href={`/listings`} className="site-link pb-1 text-[11px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.accent }}>
                View all
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {similarListings.map((sl) => (
                <ListingCard key={sl.id} theme={theme} listing={sl} slug={slug} />
              ))}
            </div>
          </div>
        )}
      </div>

      <SiteFooter theme={theme} business={business} website={website} slug={slug} />
      <div ref={chatWidgetRef}>
        <ChatWidget
          businessName={business.name}
          businessSlug={slug}
          primaryColor={theme.accent}
          secondaryColor={website?.secondary_color || '#6E5638'}
          isPulse={theme.dark}
          cardBg={theme.surface}
          textColor={theme.text}
          font={theme.bodyFont}
          agentId={website?.agent_id || null}
          contextListingId={id as string}
        />
      </div>
    </div>
  )
}
