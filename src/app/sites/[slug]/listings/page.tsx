'use client'

import { useEffect, useState, useMemo } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import {
  Building2, Bed, Bath, Square, MapPin, Star, Phone, Search,
  SlidersHorizontal, ArrowUpDown, X, ChevronDown, Loader2,
} from 'lucide-react'
import type { Business, Listing, Website, PropertyType, ListingType, ListingStatus } from '@/types'
import { PROPERTY_TYPES, LISTING_TYPES, LISTING_STATUSES } from '@/types'
import ChatWidget from '../chat-widget'
import ListingDetailModal from './listing-detail-modal'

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

type SortOption = 'newest' | 'price_asc' | 'price_desc' | 'beds' | 'area'

export default function ListingsPage() {
  const params = useParams()
  const slug = params.slug as string
  const [business, setBusiness] = useState<Business | null>(null)
  const [website, setWebsite] = useState<Website | null>(null)
  const [allListings, setAllListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [propertyType, setPropertyType] = useState<PropertyType | ''>('')
  const [listingType, setListingType] = useState<ListingType | ''>('')
  const [status, setStatus] = useState<ListingStatus | ''>('')
  const [minPrice, setMinPrice] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [minBeds, setMinBeds] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('newest')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null)

  useEffect(() => {
    async function fetchData() {
      const supabase = createClient()
      const { data: biz } = await supabase.from('businesses').select('*').eq('slug', slug).single()
      if (biz) {
        setBusiness(biz)
        const { data: site } = await supabase.from('websites').select('*').eq('business_id', biz.id).single()
        if (site) setWebsite(site as unknown as Website)
        const { data: list } = await supabase.from('listings').select('*').eq('business_id', biz.id).eq('is_active', true).order('created_at', { ascending: false })
        setAllListings((list ?? []) as Listing[])
      }
      setLoading(false)
    }
    fetchData()
  }, [slug])

  useEffect(() => { if (website?.font) { const id = `font-${website.font}`; if (!document.getElementById(id)) { const link = document.createElement('link'); link.id = id; link.rel = 'stylesheet'; link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(website.font)}:wght@400;500;600;700&display=swap`; document.head.appendChild(link) } } }, [website?.font])

  const filtered = useMemo(() => {
    let result = [...allListings]
    if (search) { const q = search.toLowerCase(); result = result.filter((l) => l.title.toLowerCase().includes(q) || l.street_address?.toLowerCase().includes(q) || l.city?.toLowerCase().includes(q) || l.state?.toLowerCase().includes(q) || l.zip?.includes(q)) }
    if (propertyType) result = result.filter((l) => l.property_type === propertyType)
    if (listingType) result = result.filter((l) => l.listing_type === listingType)
    if (status) result = result.filter((l) => l.status === status)
    if (minPrice) result = result.filter((l) => (l.price || 0) >= Number(minPrice))
    if (maxPrice) result = result.filter((l) => (l.price || 0) <= Number(maxPrice))
    if (minBeds) result = result.filter((l) => (l.bedrooms || 0) >= Number(minBeds))
    switch (sortBy) {
      case 'price_asc': result.sort((a, b) => (a.price || 0) - (b.price || 0)); break
      case 'price_desc': result.sort((a, b) => (b.price || 0) - (a.price || 0)); break
      case 'beds': result.sort((a, b) => (b.bedrooms || 0) - (a.bedrooms || 0)); break
      case 'area': result.sort((a, b) => (b.area_sqft || 0) - (a.area_sqft || 0)); break
      default: result.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    }
    return result
  }, [allListings, search, propertyType, listingType, status, minPrice, maxPrice, minBeds, sortBy])

  const clearFilters = () => { setSearch(''); setPropertyType(''); setListingType(''); setStatus(''); setMinPrice(''); setMaxPrice(''); setMinBeds(''); setSortBy('newest') }
  const hasFilters = search || propertyType || listingType || status || minPrice || maxPrice || minBeds || sortBy !== 'newest'

  if (loading) return <div className="min-h-screen flex items-center justify-center" style={{ background: '#faf9f7' }}><Loader2 className="w-6 h-6 animate-spin" style={{ color: '#1a3a2a' }} /></div>
  if (!business) return <div className="min-h-screen flex items-center justify-center" style={{ background: '#faf9f7' }}>Site not found</div>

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
  const inputBg = isPulse ? darkenLocal(p, 160) : '#ffffff'
  const borderColor = isPulse ? '#333' : '#e5e5e5'

  return (
    <div className="min-h-screen" style={{ background: bg, fontFamily: font }}>
      <header className="flex items-center justify-between px-8 py-4" style={{ background: 'transparent' }}>
        <div className="flex items-center gap-2">
          {w?.logo_url ? <img src={w.logo_url} alt="Logo" className="w-8 h-8 rounded-full object-cover" /> : <div className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: s }}><Star className="w-4 h-4 text-white" fill="white" /></div>}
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

      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="mb-8">
          <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>Browse Our Properties</p>
          <h1 className="text-3xl font-bold mb-2" style={{ color: textColor }}>All Listings</h1>
          <p className="text-[14px]" style={{ color: mutedColor }}>{filtered.length} {filtered.length === 1 ? 'property' : 'properties'} found</p>
        </div>

        <div className="flex gap-6">
          <aside className={`w-64 shrink-0 ${filtersOpen ? 'block' : 'hidden'} lg:block`}>
            <div className="rounded-xl p-5 space-y-5" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-bold flex items-center gap-2" style={{ color: textColor }}><SlidersHorizontal className="w-4 h-4" />Filters</h3>
                {hasFilters && <button onClick={clearFilters} className="text-[11px] font-medium" style={{ color: s }}>Clear All</button>}
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: mutedColor }}>Property Type</label>
                <select value={propertyType} onChange={(e) => setPropertyType(e.target.value as PropertyType | '')} className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor, background: inputBg, color: textColor }}>
                  <option value="">All Types</option>
                  {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: mutedColor }}>Listing Type</label>
                <select value={listingType} onChange={(e) => setListingType(e.target.value as ListingType | '')} className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor, background: inputBg, color: textColor }}>
                  <option value="">All</option>
                  {LISTING_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: mutedColor }}>Status</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as ListingStatus | '')} className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor, background: inputBg, color: textColor }}>
                  <option value="">All</option>
                  {LISTING_STATUSES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: mutedColor }}>Price Range</label>
                <div className="flex items-center gap-2">
                  <input type="number" placeholder="Min" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} className="w-1/2 text-[12px] px-2 py-2 rounded-lg border outline-none" style={{ borderColor, background: inputBg, color: textColor }} />
                  <span className="text-[12px]" style={{ color: mutedColor }}>&ndash;</span>
                  <input type="number" placeholder="Max" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} className="w-1/2 text-[12px] px-2 py-2 rounded-lg border outline-none" style={{ borderColor, background: inputBg, color: textColor }} />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: mutedColor }}>Min Bedrooms</label>
                <input type="number" placeholder="Any" value={minBeds} onChange={(e) => setMinBeds(e.target.value)} className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor, background: inputBg, color: textColor }} />
              </div>

              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider mb-1.5 block" style={{ color: mutedColor }}>Sort By</label>
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)} className="w-full text-[12px] px-3 py-2 rounded-lg border outline-none" style={{ borderColor, background: inputBg, color: textColor }}>
                  <option value="newest">Newest First</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="beds">Most Bedrooms</option>
                  <option value="area">Largest Area</option>
                </select>
              </div>
            </div>
          </aside>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex-1 flex items-center gap-2 px-4 py-2.5 rounded-xl border" style={{ borderColor, background: inputBg }}>
                <Search className="w-4 h-4" style={{ color: mutedColor }} />
                <input className="flex-1 text-[13px] bg-transparent outline-none" style={{ color: textColor }} placeholder="Search by name, address, city, or zip..." value={search} onChange={(e) => setSearch(e.target.value)} />
                {search && <button onClick={() => setSearch('')}><X className="w-3.5 h-3.5" style={{ color: mutedColor }} /></button>}
              </div>
              <button onClick={() => setFiltersOpen(!filtersOpen)} className="lg:hidden flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-[12px] font-medium" style={{ borderColor, background: inputBg, color: textColor }}>
                <SlidersHorizontal className="w-4 h-4" />Filters
              </button>
              <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[12px]" style={{ borderColor, background: inputBg, color: mutedColor }}>
                <ArrowUpDown className="w-3.5 h-3.5" />
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)} className="bg-transparent outline-none text-[12px] cursor-pointer" style={{ color: textColor }}>
                  <option value="newest">Newest</option>
                  <option value="price_asc">Price ↑</option>
                  <option value="price_desc">Price ↓</option>
                  <option value="beds">Beds</option>
                  <option value="area">Area</option>
                </select>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="text-center py-20 rounded-xl" style={{ background: cardBg, border: `1px solid ${borderColor}` }}>
                <Building2 className="w-12 h-12 mx-auto mb-3" style={{ color: borderColor }} />
                <p className="text-[15px] font-medium mb-1" style={{ color: textColor }}>No properties found</p>
                <p className="text-[13px]" style={{ color: mutedColor }}>Try adjusting your filters or search terms.</p>
                {hasFilters && <button onClick={clearFilters} className="mt-3 text-[12px] font-semibold" style={{ color: s }}>Clear Filters</button>}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {filtered.map((listing, i) => (
                  <div
                    key={listing.id}
                    onClick={() => setSelectedListingId(listing.id)}
                    className="rounded-xl overflow-hidden transition-all hover:shadow-xl group cursor-pointer"
                    style={{ background: cardBg, border: `1px solid ${borderColor}` }}
                  >
                    <div className="relative h-48 w-full overflow-hidden" style={{ background: gradients[i % gradients.length] }}>
                      {listing.photos && listing.photos.length > 0 ? (
                        <img src={listing.photos[0]} alt={listing.title} className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center transition-transform group-hover:scale-105">
                          <Building2 className="w-16 h-16 text-white/15" />
                        </div>
                      )}
                      <div className="absolute top-3 left-3 flex gap-1.5">
                        {listing.is_featured && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style={{ background: 'rgba(245,158,11,0.9)' }}>Featured</span>}
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style={{ background: listing.listing_type === 'for_sale' ? 'rgba(5,150,105,0.9)' : 'rgba(79,70,229,0.9)' }}>
                          {listing.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'}
                        </span>
                      </div>
                      <div className="absolute top-3 right-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold" style={{ background: 'rgba(255,255,255,0.9)', color: '#333' }}>
                          {listing.status.charAt(0).toUpperCase() + listing.status.slice(1)}
                        </span>
                      </div>
                    </div>
                    <div className="p-4">
                      <div className="flex items-start justify-between mb-1.5">
                        <h3 className="text-[15px] font-bold leading-tight" style={{ color: textColor }}>{listing.title}</h3>
                        <span className="text-[16px] font-bold shrink-0 ml-2" style={{ color: p }}>
                          {listing.price ? `$${listing.price.toLocaleString()}` : 'TBD'}
                          {listing.listing_type === 'for_rent' && <span className="text-[11px] font-normal">/mo</span>}
                        </span>
                      </div>
                      {(listing.street_address || listing.city) && (
                        <div className="flex items-center gap-1 mb-3">
                          <MapPin className="w-3 h-3 shrink-0" style={{ color: s }} />
                          <span className="text-[12px] truncate" style={{ color: mutedColor }}>
                            {[listing.street_address, listing.city, listing.state].filter(Boolean).join(', ')}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center gap-4 mb-3 pb-3" style={{ borderBottom: `1px solid ${borderColor}` }}>
                        {listing.bedrooms != null && <span className="flex items-center gap-1 text-[12px]" style={{ color: textColor }}><Bed className="w-3.5 h-3.5" style={{ color: s }} />{listing.bedrooms} {listing.bedrooms === 1 ? 'Bed' : 'Beds'}</span>}
                        {listing.bathrooms != null && <span className="flex items-center gap-1 text-[12px]" style={{ color: textColor }}><Bath className="w-3.5 h-3.5" style={{ color: s }} />{listing.bathrooms} {listing.bathrooms === 1 ? 'Bath' : 'Baths'}</span>}
                        {listing.area_sqft != null && <span className="flex items-center gap-1 text-[12px]" style={{ color: textColor }}><Square className="w-3.5 h-3.5" style={{ color: s }} />{listing.area_sqft.toLocaleString()} sqft</span>}
                      </div>
                      {listing.description && <p className="text-[12px] leading-relaxed line-clamp-2" style={{ color: mutedColor }}>{listing.description}</p>}
                      {listing.features && listing.features.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-3">
                          {listing.features.slice(0, 3).map((f) => (
                            <span key={f} className="px-2 py-0.5 rounded-full text-[10px] font-medium" style={{ background: `${s}15`, color: s }}>{f}</span>
                          ))}
                          {listing.features.length > 3 && <span className="px-2 py-0.5 rounded-full text-[10px]" style={{ background: `${s}10`, color: mutedColor }}>+{listing.features.length - 3} more</span>}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className="py-8 px-8 border-t mt-12" style={{ borderColor, background: 'transparent' }}>
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <span className="text-[12px]" style={{ color: mutedColor }}>Powered by EstateCall AI</span>
          <span className="text-[12px]" style={{ color: mutedColor }}>&copy; {new Date().getFullYear()} {w?.footer_text || 'All rights reserved'}</span>
        </div>
      </footer>

      {selectedListingId && (
        <ListingDetailModal
          listingId={selectedListingId}
          slug={slug}
          website={website}
          business={business}
          onClose={() => setSelectedListingId(null)}
        />
      )}

      <ChatWidget businessName={business.name} businessSlug={slug} primaryColor={p} secondaryColor={s} isPulse={isPulse} cardBg={cardBg} textColor={textColor} font={font} />
    </div>
  )
}
