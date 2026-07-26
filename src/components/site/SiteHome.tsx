'use client'

import { useRef, useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Search, ArrowRight, ArrowLeft, ChevronDown, Phone, Mail, MapPin, Quote, Star,
} from 'lucide-react'
import type { Business, Listing, Website, WebsiteSection, WebsiteTestimonial, WebsiteStat, PropertyType, ListingType } from '@/types'
import { PROPERTY_TYPES } from '@/types'
import {
  type SiteTheme, getSiteTheme, useSiteFonts, FALLBACK_HERO_IMAGE, FALLBACK_ABOUT_IMAGE, initials,
} from './theme'
import { SiteStyles, Eyebrow, SectionHeading, Reveal, ListingCard, FaqItem, buttonStyle, buttonHoverHandlers } from './primitives'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'
import ChatWidget from '@/app/sites/[slug]/chat-widget'

const DEFAULT_STATS: WebsiteStat[] = [
  { value: '15+', label: 'Years of Practice' },
  { value: '3,000+', label: 'Clients Advised' },
  { value: '98%', label: 'Client Satisfaction' },
]

const VALUES = [
  { n: '01', title: 'Discretion', text: 'Quiet, confidential counsel at every step — your intentions stay yours.' },
  { n: '02', title: 'Precision', text: 'Meticulous market analysis and pricing, grounded in data and instinct.' },
  { n: '03', title: 'Enduring Quality', text: 'We represent properties of lasting architectural and material merit.' },
]

const PRICE_BANDS = [
  { label: 'Any price', min: '', max: '' },
  { label: 'Under $500k', min: '', max: '500000' },
  { label: '$500k – $1M', min: '500000', max: '1000000' },
  { label: '$1M – $2M', min: '1000000', max: '2000000' },
  { label: '$2M +', min: '2000000', max: '' },
]

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

function Hero({ theme, business, website, slug, listings }: { theme: SiteTheme; business: Business; website: Website | null; slug: string; listings: Listing[] }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [ptype, setPtype] = useState<PropertyType | ''>('')
  const [listingType, setListingType] = useState<ListingType | ''>('')
  const [band, setBand] = useState(0)
  const w = website

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const params = new URLSearchParams()
    if (q.trim()) params.set('q', q.trim())
    if (ptype) params.set('type', ptype)
    if (listingType) params.set('listing', listingType)
    if (PRICE_BANDS[band].min) params.set('min', PRICE_BANDS[band].min)
    if (PRICE_BANDS[band].max) params.set('max', PRICE_BANDS[band].max)
    router.push(`/sites/${slug}/listings${params.toString() ? `?${params.toString()}` : ''}`)
  }

  const selectStyle = {
    background: 'transparent',
    color: '#F2EFE9',
    border: 'none',
    outline: 'none',
    fontSize: '13px',
    cursor: 'pointer',
    width: '100%',
    appearance: 'none' as const,
  }

  return (
    <section className="relative flex min-h-[100svh] items-end overflow-hidden" style={{ background: '#121110' }}>
      {/* Full-bleed image */}
      <img
        src={w?.hero_image_url || FALLBACK_HERO_IMAGE}
        alt={w?.hero_heading || 'Featured property'}
        className="site-fade-in absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(18,17,16,0.42) 0%, rgba(18,17,16,0.28) 45%, rgba(18,17,16,0.78) 100%)' }} />

      {/* Content */}
      <div className="relative mx-auto w-full max-w-7xl px-6 pb-16 pt-40 lg:px-10">
        <div className="max-w-3xl">
          {w?.hero_badge && (
            <p className="site-fade-up mb-6 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.3em] text-[#E4D3B4]" style={{ animationDelay: '120ms' }}>
              <span aria-hidden className="inline-block h-px w-10" style={{ background: '#E4D3B4', opacity: 0.7 }} />
              {w.hero_badge}
            </p>
          )}
          <h1
            className="site-fade-up text-[44px] font-medium leading-[1.06] tracking-[-0.01em] text-[#FAFAF8] sm:text-[64px] lg:text-[76px]"
            style={{ fontFamily: theme.serifStack, animationDelay: '220ms' }}
          >
            {w?.hero_heading || 'Considered properties, quietly found.'}
          </h1>
          <p className="site-fade-up mt-6 max-w-xl text-[15px] leading-[1.8] text-[#D8D4CC]" style={{ animationDelay: '340ms' }}>
            {w?.hero_subheading || 'A boutique practice representing exceptional homes — and the people who appreciate them.'}
          </p>
        </div>

        {/* Search bar */}
        <form
          onSubmit={submit}
          className="site-fade-up mt-12 grid gap-px overflow-hidden md:grid-cols-[1.5fr_1fr_1fr_1fr_auto]"
          style={{ background: 'rgba(250,250,248,0.14)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', border: '1px solid rgba(250,250,248,0.22)', borderRadius: '2px', animationDelay: '460ms', maxWidth: '980px' }}
          role="search"
          aria-label="Property search"
        >
          <div className="flex items-center gap-3 px-5 py-4" style={{ background: 'rgba(18,17,16,0.42)' }}>
            <Search className="h-4 w-4 shrink-0" strokeWidth={1.5} style={{ color: '#E4D3B4' }} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="City, address, or keyword"
              aria-label="Location or keyword"
              className="w-full bg-transparent text-[13px] text-[#FAFAF8] outline-none placeholder:text-[#9B958A]"
            />
          </div>
          <div className="relative flex items-center px-5 py-4" style={{ background: 'rgba(18,17,16,0.42)' }}>
            <select value={ptype} onChange={(e) => setPtype(e.target.value as PropertyType | '')} aria-label="Property type" style={selectStyle}>
              <option value="" style={{ color: '#1C1B19' }}>Any type</option>
              {PROPERTY_TYPES.map((t) => (
                <option key={t.value} value={t.value} style={{ color: '#1C1B19' }}>{t.label}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 h-3.5 w-3.5" strokeWidth={1.5} style={{ color: '#E4D3B4' }} />
          </div>
          <div className="relative flex items-center px-5 py-4" style={{ background: 'rgba(18,17,16,0.42)' }}>
            <select value={listingType} onChange={(e) => setListingType(e.target.value as ListingType | '')} aria-label="Buy or rent" style={selectStyle}>
              <option value="" style={{ color: '#1C1B19' }}>Buy or rent</option>
              <option value="for_sale" style={{ color: '#1C1B19' }}>For sale</option>
              <option value="for_rent" style={{ color: '#1C1B19' }}>For rent</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 h-3.5 w-3.5" strokeWidth={1.5} style={{ color: '#E4D3B4' }} />
          </div>
          <div className="relative flex items-center px-5 py-4" style={{ background: 'rgba(18,17,16,0.42)' }}>
            <select value={band} onChange={(e) => setBand(Number(e.target.value))} aria-label="Price range" style={selectStyle}>
              {PRICE_BANDS.map((b, i) => (
                <option key={b.label} value={i} style={{ color: '#1C1B19' }}>{b.label}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 h-3.5 w-3.5" strokeWidth={1.5} style={{ color: '#E4D3B4' }} />
          </div>
          <button
            type="submit"
            className="flex items-center justify-center gap-2 px-8 py-4 text-[11px] font-medium uppercase tracking-[0.2em] transition-colors duration-300"
            style={{ background: '#FAFAF8', color: '#1C1B19' }}
            onMouseEnter={(e) => { e.currentTarget.style.background = '#E4D3B4' }}
            onMouseLeave={(e) => { e.currentTarget.style.background = '#FAFAF8' }}
          >
            Search
          </button>
        </form>

        {/* Quick figures */}
        <div className="site-fade-up mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 text-[#D8D4CC]" style={{ animationDelay: '560ms' }}>
          {listings.length > 0 && (
            <>
              <p className="text-[12px] tracking-[0.14em]">
                <span className="mr-2" style={{ fontFamily: theme.serifStack, fontSize: '18px', color: '#FAFAF8' }}>{listings.length}</span>
                featured residences
              </p>
              <span aria-hidden className="h-4 w-px" style={{ background: 'rgba(250,250,248,0.3)' }} />
            </>
          )}
          <p className="flex items-center gap-2 text-[12px] tracking-[0.14em]">
            <Star className="h-3.5 w-3.5" strokeWidth={1} fill="#E4D3B4" style={{ color: '#E4D3B4' }} />
            AI concierge, available 24 / 7
          </p>
        </div>
      </div>

      {/* Scroll hint */}
      <div className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 lg:block" aria-hidden>
        <div className="flex h-9 w-[22px] items-start justify-center rounded-full pt-2" style={{ border: '1px solid rgba(250,250,248,0.4)' }}>
          <span className="h-1.5 w-px" style={{ background: '#FAFAF8', animation: 'siteScrollHint 1.8s ease infinite' }} />
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Featured listings carousel                                          */
/* ------------------------------------------------------------------ */

function FeaturedCarousel({ theme, listings, slug }: { theme: SiteTheme; listings: Listing[]; slug: string }) {
  const trackRef = useRef<HTMLDivElement>(null)

  const scroll = (dir: 1 | -1) => {
    const el = trackRef.current
    if (!el) return
    el.scrollBy({ left: dir * (el.clientWidth * 0.7), behavior: 'smooth' })
  }

  return (
    <section id="listings" className="py-24 lg:py-32" style={{ background: theme.bg }}>
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <Reveal>
          <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
            <SectionHeading theme={theme} eyebrow="The Portfolio" title="Featured residences" />
            <div className="flex items-center gap-3">
              <button
                onClick={() => scroll(-1)}
                aria-label="Previous properties"
                className="flex h-11 w-11 items-center justify-center transition-colors duration-300"
                style={{ border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = theme.accent; e.currentTarget.style.color = theme.accent }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = theme.hairline; e.currentTarget.style.color = theme.text }}
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <button
                onClick={() => scroll(1)}
                aria-label="Next properties"
                className="flex h-11 w-11 items-center justify-center transition-colors duration-300"
                style={{ border: `1px solid ${theme.hairline}`, color: theme.text, borderRadius: '2px' }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = theme.accent; e.currentTarget.style.color = theme.accent }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = theme.hairline; e.currentTarget.style.color = theme.text }}
              >
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </Reveal>
        <Reveal delay={120}>
          <div ref={trackRef} className="site-scroll-x -mx-6 flex snap-x snap-mandatory gap-6 overflow-x-auto px-6 pb-4 lg:-mx-10 lg:px-10">
            {listings.map((listing) => (
              <div key={listing.id} className="w-[320px] shrink-0 snap-start sm:w-[380px]">
                <ListingCard theme={theme} listing={listing} slug={slug} />
              </div>
            ))}
          </div>
        </Reveal>
        <Reveal delay={200}>
          <div className="mt-10">
            <Link href={`/sites/${slug}/listings`} className="site-link inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.accent }}>
              View all properties <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* About + stats + values                                              */
/* ------------------------------------------------------------------ */

function AboutSection({ theme, website }: { theme: SiteTheme; website: Website | null }) {
  const w = website
  if (!w?.about_text) return null
  const stats = (w.stats && w.stats.length > 0 ? w.stats : DEFAULT_STATS) as WebsiteStat[]

  return (
    <section id="about" className="py-24 lg:py-32" style={{ background: theme.raised }}>
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <div className="grid gap-14 lg:grid-cols-2 lg:gap-20">
          <Reveal>
            <div className="relative">
              <div className="site-img-zoom overflow-hidden" style={{ borderRadius: '2px' }}>
                <img
                  src={FALLBACK_ABOUT_IMAGE}
                  alt="Architectural interior detail"
                  loading="lazy"
                  className="aspect-[4/5] w-full object-cover"
                />
              </div>
              {/* quiet offset frame */}
              <div aria-hidden className="absolute -bottom-4 -right-4 -z-0 h-full w-full" style={{ border: `1px solid ${theme.accent}`, opacity: 0.35, borderRadius: '2px' }} />
            </div>
          </Reveal>
          <div>
            <Reveal>
              <SectionHeading theme={theme} eyebrow="The Practice" title={w?.about_heading || 'About us'} />
            </Reveal>
            <Reveal delay={120}>
              <p className="mt-6 text-[15px] leading-[1.9]" style={{ color: theme.muted }}>
                {w.about_text}
              </p>
            </Reveal>
            <Reveal delay={200}>
              <div className="mt-10 grid grid-cols-3 gap-6" style={{ borderTop: `1px solid ${theme.hairline}`, paddingTop: '32px' }}>
                {stats.map((s) => (
                  <div key={s.label}>
                    <div className="text-[30px] font-medium leading-none" style={{ fontFamily: theme.serifStack, color: theme.text }}>
                      {s.value}
                    </div>
                    <div className="mt-2 text-[10px] uppercase tracking-[0.18em]" style={{ color: theme.faint }}>
                      {s.label}
                    </div>
                  </div>
                ))}
              </div>
            </Reveal>
            <Reveal delay={280}>
              <div className="mt-12 space-y-7">
                {VALUES.map((v) => (
                  <div key={v.n} className="grid grid-cols-[auto_1fr] items-start gap-5">
                    <span className="text-[12px] tracking-[0.2em]" style={{ color: theme.accent, fontFamily: theme.serifStack }}>{v.n}</span>
                    <div>
                      <h3 className="text-[16px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>{v.title}</h3>
                      <p className="mt-1 text-[13px] leading-[1.7]" style={{ color: theme.muted }}>{v.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Services — editorial numbered list                                  */
/* ------------------------------------------------------------------ */

function ServicesSection({ theme, website }: { theme: SiteTheme; website: Website | null }) {
  const services = (website?.services || []) as WebsiteSection[]
  if (services.length === 0) return null
  return (
    <section id="services" className="py-24 lg:py-32" style={{ background: theme.bg }}>
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <div className="grid gap-14 lg:grid-cols-[1fr_1.6fr] lg:gap-20">
          <Reveal>
            <div className="lg:sticky lg:top-32">
              <SectionHeading theme={theme} eyebrow="Expertise" title={website?.services_heading || 'Our specialties'} />
              <p className="mt-6 max-w-sm text-[14px] leading-[1.8]" style={{ color: theme.muted }}>
                Full-service representation for buyers, sellers, and investors — conducted with rigor and restraint.
              </p>
            </div>
          </Reveal>
          <div>
            {services.map((svc, i) => (
              <Reveal key={`${svc.title}-${i}`} delay={i * 80}>
                <div className="group grid grid-cols-[auto_1fr] items-baseline gap-6 py-8 sm:gap-10" style={{ borderTop: `1px solid ${theme.hairline}` }}>
                  <span className="text-[12px] tracking-[0.2em] transition-colors duration-300" style={{ color: theme.faint, fontFamily: theme.serifStack }}>
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div>
                    <h3 className="text-[22px] font-medium transition-colors duration-300 group-hover:opacity-70" style={{ fontFamily: theme.serifStack, color: theme.text }}>
                      {svc.title}
                    </h3>
                    {svc.description && (
                      <p className="mt-2 max-w-xl text-[14px] leading-[1.8]" style={{ color: theme.muted }}>
                        {svc.description}
                      </p>
                    )}
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Testimonials                                                        */
/* ------------------------------------------------------------------ */

function TestimonialsSection({ theme, website }: { theme: SiteTheme; website: Website | null }) {
  const reviews = (website?.testimonials || []) as WebsiteTestimonial[]
  if (reviews.length === 0) return null
  return (
    <section id="reviews" className="py-24 lg:py-32" style={{ background: theme.raised }}>
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <Reveal>
          <SectionHeading theme={theme} eyebrow="In Their Words" title="What our clients say" align="center" />
        </Reveal>
        <div className="mt-14 grid gap-px overflow-hidden md:grid-cols-3" style={{ background: theme.hairline, border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
          {reviews.map((r, i) => (
            <Reveal key={`${r.name}-${i}`} delay={i * 90} className="h-full">
              <figure className="flex h-full flex-col p-8 lg:p-10" style={{ background: theme.surface }}>
                <Quote className="mb-6 h-6 w-6 -scale-x-100" strokeWidth={1} style={{ color: theme.accent }} aria-hidden />
                <blockquote className="flex-1 text-[15px] leading-[1.85]" style={{ color: theme.muted, fontFamily: theme.serifStack, fontStyle: 'italic' }}>
                  {r.text}
                </blockquote>
                <figcaption className="mt-8 flex items-center gap-4" style={{ borderTop: `1px solid ${theme.hairline}`, paddingTop: '20px' }}>
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center text-[12px]"
                    style={{ background: theme.raised, color: theme.accent, borderRadius: '2px', fontFamily: theme.serifStack }}
                    aria-hidden
                  >
                    {initials(r.name)}
                  </span>
                  <div>
                    <div className="text-[13px] font-medium" style={{ color: theme.text }}>{r.name}</div>
                    <div className="text-[11px] uppercase tracking-[0.14em]" style={{ color: theme.faint }}>{r.role}</div>
                  </div>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Team                                                                */
/* ------------------------------------------------------------------ */

function TeamSection({ theme, website }: { theme: SiteTheme; website: Website | null }) {
  const team = (website?.team || []) as WebsiteSection[]
  if (team.length === 0) return null
  return (
    <section id="team" className="py-24 lg:py-32" style={{ background: theme.bg }}>
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <Reveal>
          <SectionHeading theme={theme} eyebrow="Our People" title="Meet the team" align="center" />
        </Reveal>
        <div className={`mt-14 grid gap-10 sm:grid-cols-2 ${team.length > 2 ? 'lg:grid-cols-4' : 'lg:grid-cols-2 max-w-3xl mx-auto'}`}>
          {team.map((m, i) => (
            <Reveal key={`${m.title}-${i}`} delay={i * 80}>
              <div className="group text-center">
                <div className="site-img-zoom mx-auto mb-5 flex aspect-[4/5] max-w-[240px] items-center justify-center overflow-hidden" style={{ background: theme.raised, borderRadius: '2px' }}>
                  <span className="text-[44px] font-medium transition-transform duration-700 group-hover:scale-105" style={{ fontFamily: theme.serifStack, color: theme.accent, opacity: 0.85 }}>
                    {initials(m.title) || '·'}
                  </span>
                </div>
                <h3 className="text-[18px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>{m.title}</h3>
                <p className="mt-1 text-[11px] uppercase tracking-[0.18em]" style={{ color: theme.faint }}>{m.description}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Partners — quiet wordmark strip                                     */
/* ------------------------------------------------------------------ */

function PartnersSection({ theme, website }: { theme: SiteTheme; website: Website | null }) {
  const partners = (website?.partners || []) as WebsiteSection[]
  if (partners.length === 0) return null
  return (
    <section id="partners" className="py-16" style={{ background: theme.bg, borderTop: `1px solid ${theme.hairline}`, borderBottom: `1px solid ${theme.hairline}` }}>
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <p className="mb-8 text-center text-[10px] font-medium uppercase tracking-[0.3em]" style={{ color: theme.faint }}>
          Trusted network — lenders & partners
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-12 gap-y-5">
          {partners.map((pt, i) => (
            <span key={`${pt.title}-${i}`} className="text-[17px] font-medium opacity-55 transition-opacity duration-300 hover:opacity-100" style={{ fontFamily: theme.serifStack, color: theme.text }} title={pt.description}>
              {pt.title}
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* FAQ accordion                                                       */
/* ------------------------------------------------------------------ */

function FaqSection({ theme, website }: { theme: SiteTheme; website: Website | null }) {
  const faq = (website?.faq || []) as WebsiteSection[]
  if (faq.length === 0) return null
  return (
    <section id="faq" className="py-24 lg:py-32" style={{ background: theme.raised }}>
      <div className="mx-auto max-w-3xl px-6 lg:px-10">
        <Reveal>
          <SectionHeading theme={theme} eyebrow="Guidance" title="Questions, answered" align="center" />
        </Reveal>
        <Reveal delay={120}>
          <div className="mt-12" style={{ borderTop: `1px solid ${theme.hairline}` }}>
            {faq.map((item, i) => (
              <FaqItem key={`${item.title}-${i}`} theme={theme} question={item.title} answer={item.description} />
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Contact                                                             */
/* ------------------------------------------------------------------ */

function ContactSection({ theme, business, website, slug }: { theme: SiteTheme; business: Business; website: Website | null; slug: string }) {
  const w = website
  return (
    <section id="contact" className="py-24 lg:py-32" style={{ background: theme.bg }}>
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <div className="grid gap-14 lg:grid-cols-2 lg:gap-20">
          <div>
            <Reveal>
              <SectionHeading theme={theme} eyebrow="Begin" title={w?.contact_heading || 'Get in touch'} intro={w?.contact_text || 'We would be pleased to hear from you.'} />
            </Reveal>
            <Reveal delay={140}>
              <div className="mt-10 space-y-5">
                {business.phone && (
                  <a href={`tel:${business.phone}`} className="flex items-center gap-4 transition-opacity duration-300 hover:opacity-70">
                    <span className="flex h-11 w-11 items-center justify-center" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                      <Phone className="h-4 w-4" strokeWidth={1.5} style={{ color: theme.accent }} />
                    </span>
                    <span>
                      <span className="block text-[10px] uppercase tracking-[0.2em]" style={{ color: theme.faint }}>Telephone</span>
                      <span className="text-[15px]" style={{ color: theme.text, fontFamily: theme.serifStack }}>{business.phone}</span>
                    </span>
                  </a>
                )}
                {business.email && (
                  <a href={`mailto:${business.email}`} className="flex items-center gap-4 transition-opacity duration-300 hover:opacity-70">
                    <span className="flex h-11 w-11 items-center justify-center" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                      <Mail className="h-4 w-4" strokeWidth={1.5} style={{ color: theme.accent }} />
                    </span>
                    <span>
                      <span className="block text-[10px] uppercase tracking-[0.2em]" style={{ color: theme.faint }}>Email</span>
                      <span className="text-[15px]" style={{ color: theme.text, fontFamily: theme.serifStack }}>{business.email}</span>
                    </span>
                  </a>
                )}
                {business.address && (
                  <div className="flex items-center gap-4">
                    <span className="flex h-11 w-11 items-center justify-center" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                      <MapPin className="h-4 w-4" strokeWidth={1.5} style={{ color: theme.accent }} />
                    </span>
                    <span>
                      <span className="block text-[10px] uppercase tracking-[0.2em]" style={{ color: theme.faint }}>Office</span>
                      <span className="text-[15px]" style={{ color: theme.text, fontFamily: theme.serifStack }}>{business.address}</span>
                    </span>
                  </div>
                )}
              </div>
            </Reveal>
          </div>
          <Reveal delay={200}>
            <div className="flex h-full flex-col justify-center p-10 lg:p-14" style={{ background: theme.dark ? theme.surface : '#141310', borderRadius: '2px' }}>
              <p className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.28em]" style={{ color: '#C2A878' }}>
                <span aria-hidden className="inline-block h-px w-8" style={{ background: '#C2A878', opacity: 0.6 }} />
                Private Viewing
              </p>
              <h3 className="mt-5 text-[28px] font-medium leading-[1.25] text-[#F2EFE9] lg:text-[34px]" style={{ fontFamily: theme.serifStack }}>
                Experience a property in person, at your convenience.
              </h3>
              <p className="mt-4 text-[14px] leading-[1.8] text-[#A8A29A]">
                Our AI concierge arranges viewings around your schedule — day or night, in under a minute.
              </p>
              <div className="mt-9 flex flex-wrap gap-4">
                <Link href={`/sites/${slug}/chat`} style={buttonStyle({ ...theme, dark: true, bg: '#121110', surface: '#1A1917', raised: '#161514', text: '#F2EFE9', muted: '#A8A29A', faint: '#6E6A63', hairline: '#2A2825' } as SiteTheme, 'light')} {...buttonHoverHandlers('light')}>
                  Open Concierge <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
                <Link href={`/sites/${slug}/listings`} style={{ ...buttonStyle({ ...theme, dark: true, bg: '#121110', surface: '#1A1917', raised: '#161514', text: '#F2EFE9', muted: '#A8A29A', faint: '#6E6A63', hairline: 'rgba(242,239,233,0.18)' } as SiteTheme, 'outline'), color: '#F2EFE9' }} {...buttonHoverHandlers('outline', { ...theme, hairline: 'rgba(242,239,233,0.18)', text: '#F2EFE9' } as SiteTheme)}>
                  Browse Properties
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Page composition                                                    */
/* ------------------------------------------------------------------ */

export default function SiteHome({
  business,
  website,
  listings,
  slug,
  preview = false,
}: {
  business: Business
  website: Website | null
  listings: Listing[]
  slug: string
  /** rendered inside the builder preview — suppresses the floating widget */
  preview?: boolean
}) {
  const theme = getSiteTheme(website)
  useSiteFonts(theme)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <div className="site-page min-h-screen" style={{ background: theme.bg, fontFamily: theme.bodyStack, ['--site-accent' as string]: theme.accent, ['--site-accent-soft' as string]: theme.accentSoft, ['--site-faint' as string]: theme.faint } as React.CSSProperties}>
      <SiteStyles />
      <SiteHeader theme={theme} business={business} website={website} slug={slug} />
      <main>
        <Hero theme={theme} business={business} website={website} slug={slug} listings={listings} />
        {listings.length > 0 && <FeaturedCarousel theme={theme} listings={listings} slug={slug} />}
        <AboutSection theme={theme} website={website} />
        <ServicesSection theme={theme} website={website} />
        <TestimonialsSection theme={theme} website={website} />
        <TeamSection theme={theme} website={website} />
        <PartnersSection theme={theme} website={website} />
        <FaqSection theme={theme} website={website} />
        <ContactSection theme={theme} business={business} website={website} slug={slug} />
      </main>
      <SiteFooter theme={theme} business={business} website={website} slug={slug} />
      {mounted && !preview && (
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
      )}
    </div>
  )
}
