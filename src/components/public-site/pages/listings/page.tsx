'use client'

import { useEffect, useState, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  Search, SlidersHorizontal, X, Loader2, LayoutGrid, Rows3, Map as MapIcon, Building2,
} from 'lucide-react'
import type { Business, Listing, Website, PropertyType, ListingType, ListingStatus } from '@/types'
import { PROPERTY_TYPES } from '@/types'
import { type SiteTheme, getSiteTheme, useSiteFonts } from '@/components/site/theme'
import { SiteStyles, Eyebrow, ListingCard } from '@/components/site/primitives'
import SiteHeader from '@/components/site/SiteHeader'
import SiteFooter from '@/components/site/SiteFooter'
import ChatWidget from '@/components/public-site/pages/chat-widget'

type SortOption = 'newest' | 'price_asc' | 'price_desc' | 'beds' | 'area'

const STATUS_OPTIONS: { value: ListingStatus | ''; label: string }[] = [
  { value: '', label: 'Any status' },
  { value: 'available', label: 'Available' },
  { value: 'pending', label: 'Pending' },
  { value: 'sold', label: 'Sold' },
  { value: 'rented', label: 'Rented' },
]

function FilterSelect({ theme, label, value, onChange, children }: { theme: SiteTheme; label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>
        {label}
      </label>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full cursor-pointer appearance-none py-2.5 pl-3 pr-8 text-[13px] outline-none transition-colors duration-300"
          style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }}
        >
          {children}
        </select>
        <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[9px]" style={{ color: theme.accent }}>▼</span>
      </div>
    </div>
  )
}

export default function ListingsPage({ businessId }: { businessId: string }) {
  const [business, setBusiness] = useState<Business | null>(null)
  const slug = business?.slug ?? ''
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
  const [minBaths, setMinBaths] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('newest')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [showMap, setShowMap] = useState(false)

  // Apply filters passed in from the homepage search bar (?q=&type=&listing=&min=&max=…)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    if (sp.get('q')) setSearch(sp.get('q')!)
    if (sp.get('type')) setPropertyType(sp.get('type') as PropertyType)
    if (sp.get('listing')) setListingType(sp.get('listing') as ListingType)
    if (sp.get('min')) setMinPrice(sp.get('min')!)
    if (sp.get('max')) setMaxPrice(sp.get('max')!)
    if (sp.get('beds')) setMinBeds(sp.get('beds')!)
    if (sp.get('baths')) setMinBaths(sp.get('baths')!)
  }, [])

  useEffect(() => {
    async function fetchData() {
      const supabase = createClient()
      const { data: site } = await supabase.from('websites').select('*').eq('business_id', businessId).eq('is_primary', true).eq('is_published', true).maybeSingle()
      if (site) {
        setWebsite(site as unknown as Website)
        const { data: biz } = await supabase.from('businesses').select('*').eq('id', site.business_id).single()
        if (!biz) { setLoading(false); return }
        setBusiness(biz)
        const { data: list } = await supabase.from('listings').select('*').eq('business_id', biz.id).eq('is_active', true).order('created_at', { ascending: false })
        setAllListings((list ?? []) as Listing[])
      }
      setLoading(false)
    }
    fetchData()
  }, [businessId])

  const theme = getSiteTheme(website)
  useSiteFonts(theme)

  const filtered = useMemo(() => {
    let result = [...allListings]
    if (search) {
      const q = search.toLowerCase()
      result = result.filter((l) => l.title.toLowerCase().includes(q) || l.street_address?.toLowerCase().includes(q) || l.city?.toLowerCase().includes(q) || l.state?.toLowerCase().includes(q) || l.zip?.includes(q))
    }
    if (propertyType) result = result.filter((l) => l.property_type === propertyType)
    if (listingType) result = result.filter((l) => l.listing_type === listingType)
    if (status) result = result.filter((l) => l.status === status)
    if (minPrice) result = result.filter((l) => (l.price || 0) >= Number(minPrice))
    if (maxPrice) result = result.filter((l) => (l.price || 0) <= Number(maxPrice))
    if (minBeds) result = result.filter((l) => (l.bedrooms || 0) >= Number(minBeds))
    if (minBaths) result = result.filter((l) => (l.bathrooms || 0) >= Number(minBaths))
    switch (sortBy) {
      case 'price_asc': result.sort((a, b) => (a.price || 0) - (b.price || 0)); break
      case 'price_desc': result.sort((a, b) => (b.price || 0) - (a.price || 0)); break
      case 'beds': result.sort((a, b) => (b.bedrooms || 0) - (a.bedrooms || 0)); break
      case 'area': result.sort((a, b) => (b.area_sqft || 0) - (a.area_sqft || 0)); break
      default: result.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    }
    return result
  }, [allListings, search, propertyType, listingType, status, minPrice, maxPrice, minBeds, minBaths, sortBy])

  const clearFilters = () => {
    setSearch(''); setPropertyType(''); setListingType(''); setStatus('')
    setMinPrice(''); setMaxPrice(''); setMinBeds(''); setMinBaths(''); setSortBy('newest')
  }
  const hasFilters = Boolean(search || propertyType || listingType || status || minPrice || maxPrice || minBeds || minBaths || sortBy !== 'newest')

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: '#9A7B4F' }} strokeWidth={1.5} />
      </div>
    )
  }
  if (!business) {
    return <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8', color: '#6B675F' }}>Site not found</div>
  }

  const mapQuery = search || [filtered[0]?.city, filtered[0]?.state].filter(Boolean).join(', ') || business.address || ''

  return (
    <div className="site-page min-h-screen" style={{ background: theme.bg, fontFamily: theme.bodyStack, ['--site-accent' as string]: theme.accent, ['--site-accent-soft' as string]: theme.accentSoft, ['--site-faint' as string]: theme.faint } as React.CSSProperties}>
      <SiteStyles />
      <SiteHeader theme={theme} business={business} website={website} slug={slug} solid />

      {/* Page intro */}
      <div className="border-b pt-[76px]" style={{ borderColor: theme.hairline, background: theme.raised }}>
        <div className="mx-auto max-w-7xl px-6 py-14 lg:px-10 lg:py-20">
          <Eyebrow theme={theme}>The Portfolio</Eyebrow>
          <div className="mt-5 flex flex-wrap items-end justify-between gap-6">
            <h1 className="text-[40px] font-medium leading-[1.1] sm:text-[52px]" style={{ fontFamily: theme.serifStack, color: theme.text }}>
              Properties
            </h1>
            <p className="pb-2 text-[13px] tracking-[0.08em]" style={{ color: theme.faint }}>
              {filtered.length} {filtered.length === 1 ? 'residence' : 'residences'}
            </p>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-6 py-12 lg:px-10">
        <div className="flex gap-10">
          {/* Filter sidebar */}
          <aside className={`w-64 shrink-0 ${filtersOpen ? 'fixed inset-0 z-50 overflow-y-auto p-6 lg:static lg:z-auto lg:p-0' : 'hidden'} lg:block`} style={filtersOpen ? { background: theme.bg } : undefined}>
            <div className="lg:sticky lg:top-28">
              <div className="mb-6 flex items-center justify-between">
                <h2 className="flex items-center gap-2.5 text-[11px] font-medium uppercase tracking-[0.24em]" style={{ color: theme.text }}>
                  <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} style={{ color: theme.accent }} />
                  Refine
                </h2>
                <div className="flex items-center gap-3">
                  {hasFilters && (
                    <button onClick={clearFilters} className="text-[11px] tracking-[0.12em] underline-offset-4 transition-colors hover:underline" style={{ color: theme.accent }}>
                      Clear all
                    </button>
                  )}
                  <button onClick={() => setFiltersOpen(false)} className="lg:hidden" aria-label="Close filters" style={{ color: theme.text }}>
                    <X className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              <div className="space-y-6">
                <FilterSelect theme={theme} label="Property type" value={propertyType} onChange={(v) => setPropertyType(v as PropertyType | '')}>
                  <option value="">All types</option>
                  {PROPERTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </FilterSelect>
                <FilterSelect theme={theme} label="Offering" value={listingType} onChange={(v) => setListingType(v as ListingType | '')}>
                  <option value="">Buy or rent</option>
                  <option value="for_sale">For sale</option>
                  <option value="for_rent">For rent</option>
                </FilterSelect>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>Min price</label>
                    <input type="number" placeholder="No min" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} className="w-full px-3 py-2.5 text-[13px] outline-none" style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }} />
                  </div>
                  <div>
                    <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>Max price</label>
                    <input type="number" placeholder="No max" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} className="w-full px-3 py-2.5 text-[13px] outline-none" style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>Min beds</label>
                    <input type="number" placeholder="Any" value={minBeds} onChange={(e) => setMinBeds(e.target.value)} className="w-full px-3 py-2.5 text-[13px] outline-none" style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }} />
                  </div>
                  <div>
                    <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }}>Min baths</label>
                    <input type="number" placeholder="Any" value={minBaths} onChange={(e) => setMinBaths(e.target.value)} className="w-full px-3 py-2.5 text-[13px] outline-none" style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }} />
                  </div>
                </div>
                <FilterSelect theme={theme} label="Status" value={status} onChange={(v) => setStatus(v as ListingStatus | '')}>
                  {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </FilterSelect>
                <FilterSelect theme={theme} label="Sort by" value={sortBy} onChange={(v) => setSortBy(v as SortOption)}>
                  <option value="newest">Newest first</option>
                  <option value="price_asc">Price · low to high</option>
                  <option value="price_desc">Price · high to low</option>
                  <option value="beds">Most bedrooms</option>
                  <option value="area">Largest area</option>
                </FilterSelect>
              </div>
            </div>
          </aside>

          {/* Results */}
          <div className="min-w-0 flex-1">
            {/* Toolbar */}
            <div className="mb-8 flex flex-wrap items-center gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3" style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                <Search className="h-4 w-4 shrink-0" strokeWidth={1.5} style={{ color: theme.accent }} />
                <input
                  className="w-full bg-transparent text-[13px] outline-none"
                  style={{ color: theme.text }}
                  placeholder="Search by name, address, city, or zip…"
                  aria-label="Search listings"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button onClick={() => setSearch('')} aria-label="Clear search" style={{ color: theme.faint }}>
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                )}
              </div>
              <button
                onClick={() => setFiltersOpen(true)}
                className="flex items-center gap-2 px-4 py-3 text-[11px] font-medium uppercase tracking-[0.16em] lg:hidden"
                style={{ border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} /> Filters
              </button>
              <button
                onClick={() => setShowMap(!showMap)}
                className="flex items-center gap-2 px-4 py-3 text-[11px] font-medium uppercase tracking-[0.16em] transition-colors duration-300"
                style={{ border: `1px solid ${showMap ? theme.accent : theme.hairline}`, color: showMap ? theme.accent : theme.text, borderRadius: '2px' }}
                aria-pressed={showMap}
              >
                <MapIcon className="h-3.5 w-3.5" strokeWidth={1.5} /> Map
              </button>
              <div className="flex" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                <button
                  onClick={() => setView('grid')}
                  aria-label="Grid view"
                  aria-pressed={view === 'grid'}
                  className="flex h-[42px] w-[42px] items-center justify-center transition-colors duration-300"
                  style={{ background: view === 'grid' ? (theme.dark ? theme.text : '#1C1B19') : 'transparent', color: view === 'grid' ? (theme.dark ? '#121110' : '#FAFAF8') : theme.muted }}
                >
                  <LayoutGrid className="h-4 w-4" strokeWidth={1.5} />
                </button>
                <button
                  onClick={() => setView('list')}
                  aria-label="List view"
                  aria-pressed={view === 'list'}
                  className="flex h-[42px] w-[42px] items-center justify-center transition-colors duration-300"
                  style={{ background: view === 'list' ? (theme.dark ? theme.text : '#1C1B19') : 'transparent', color: view === 'list' ? (theme.dark ? '#121110' : '#FAFAF8') : theme.muted, borderLeft: `1px solid ${theme.hairline}` }}
                >
                  <Rows3 className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>

            {/* Map panel */}
            {showMap && mapQuery && (
              <div className="mb-8 overflow-hidden" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                <iframe
                  title="Property locations"
                  src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=13&output=embed`}
                  className="h-[320px] w-full"
                  style={{ border: 0, filter: theme.dark ? 'grayscale(0.4) invert(0.9) hue-rotate(180deg)' : 'grayscale(0.65) contrast(1.02)' }}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            )}

            {filtered.length === 0 ? (
              <div className="py-24 text-center" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                <Building2 className="mx-auto mb-4 h-10 w-10" strokeWidth={1} style={{ color: theme.faint }} />
                <p className="text-[20px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>No properties match</p>
                <p className="mt-2 text-[13px]" style={{ color: theme.muted }}>Try adjusting your filters or search terms.</p>
                {hasFilters && (
                  <button onClick={clearFilters} className="mt-5 text-[11px] font-medium uppercase tracking-[0.2em] underline-offset-4 hover:underline" style={{ color: theme.accent }}>
                    Clear filters
                  </button>
                )}
              </div>
            ) : view === 'grid' ? (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
                {filtered.map((listing) => (
                  <ListingCard key={listing.id} theme={theme} listing={listing} slug={slug} />
                ))}
              </div>
            ) : (
              <div className="space-y-6">
                {filtered.map((listing) => (
                  <ListingCard key={listing.id} theme={theme} listing={listing} slug={slug} variant="row" />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <SiteFooter theme={theme} business={business} website={website} slug={slug} />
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
      />
    </div>
  )
}
