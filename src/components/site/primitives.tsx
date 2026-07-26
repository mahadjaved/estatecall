'use client'

import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import Link from 'next/link'
import { Bed, Bath, Square, MapPin, ArrowUpRight, Building2 } from 'lucide-react'
import type { Listing } from '@/types'
import { type SiteTheme, SITE_KEYFRAMES, formatPrice } from './theme'

/* ------------------------------------------------------------------ */
/* Global styles for the public site                                   */
/* ------------------------------------------------------------------ */

export function SiteStyles() {
  return (
    <style
      dangerouslySetInnerHTML={{
        __html: `${SITE_KEYFRAMES}
        .site-page :focus-visible { outline: 1.5px solid var(--site-accent); outline-offset: 3px; }
        .site-page ::selection { background: var(--site-accent-soft); }
        .site-link { position: relative; }
        .site-link::after { content: ''; position: absolute; left: 0; bottom: -3px; height: 1px; width: 100%; background: currentColor; transform: scaleX(0); transform-origin: right; transition: transform .35s cubic-bezier(.22,.61,.36,1); }
        .site-link:hover::after, .site-link[aria-current='true']::after { transform: scaleX(1); transform-origin: left; }
        .site-img-zoom img { transition: transform 1.4s cubic-bezier(.22,.61,.36,1), opacity .5s ease; }
        .site-img-zoom:hover img { transform: scale(1.045); }
        .site-scroll-x { scrollbar-width: none; }
        .site-scroll-x::-webkit-scrollbar { display: none; }
        .site-input::placeholder { color: var(--site-faint); }
      `,
      }}
    />
  )
}

/* ------------------------------------------------------------------ */
/* Typography                                                          */
/* ------------------------------------------------------------------ */

export function Eyebrow({ theme, children, align = 'left' }: { theme: SiteTheme; children: ReactNode; align?: 'left' | 'center' }) {
  return (
    <p
      className={`flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.28em] ${align === 'center' ? 'justify-center' : ''}`}
      style={{ color: theme.accent }}
    >
      <span aria-hidden className="inline-block h-px w-8" style={{ background: theme.accent, opacity: 0.6 }} />
      {children}
      {align === 'center' && <span aria-hidden className="inline-block h-px w-8" style={{ background: theme.accent, opacity: 0.6 }} />}
    </p>
  )
}

export function SectionHeading({
  theme,
  eyebrow,
  title,
  intro,
  align = 'left',
}: {
  theme: SiteTheme
  eyebrow?: string
  title: string
  intro?: string | null
  align?: 'left' | 'center'
}) {
  return (
    <div className={`max-w-2xl ${align === 'center' ? 'mx-auto text-center' : ''}`}>
      {eyebrow && (
        <div className="mb-5">
          <Eyebrow theme={theme} align={align}>{eyebrow}</Eyebrow>
        </div>
      )}
      <h2
        className="text-[34px] leading-[1.12] sm:text-[42px] font-medium tracking-[-0.01em]"
        style={{ fontFamily: theme.serifStack, color: theme.text }}
      >
        {title}
      </h2>
      {intro && (
        <p className="mt-5 text-[15px] leading-[1.75]" style={{ color: theme.muted }}>
          {intro}
        </p>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Buttons — flat, quiet, hairline or matte fill                       */
/* ------------------------------------------------------------------ */

const btnBase: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '10px',
  padding: '13px 26px',
  fontSize: '12px',
  fontWeight: 500,
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  borderRadius: '2px',
  transition: 'background .3s ease, color .3s ease, border-color .3s ease, opacity .3s ease',
  cursor: 'pointer',
  border: '1px solid transparent',
}

export function buttonStyle(theme: SiteTheme, kind: 'solid' | 'outline' | 'light' = 'solid'): CSSProperties {
  if (kind === 'solid') {
    return { ...btnBase, background: theme.dark ? theme.text : '#1C1B19', color: theme.dark ? '#121110' : '#FAFAF8', border: '1px solid transparent' }
  }
  if (kind === 'light') {
    return { ...btnBase, background: '#FAFAF8', color: '#1C1B19' }
  }
  return { ...btnBase, background: 'transparent', color: theme.text, border: `1px solid ${theme.hairline}` }
}

export function buttonHoverHandlers(kind: 'solid' | 'outline' | 'light' = 'solid', theme?: SiteTheme) {
  return {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget
      if (kind === 'solid' && theme) {
        el.style.background = theme.accent
        el.style.color = '#FFFFFF'
      } else if (kind === 'outline' && theme) {
        el.style.borderColor = theme.accent
        el.style.color = theme.accent
      } else if (kind === 'light') {
        el.style.opacity = '0.85'
      }
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget
      if (kind === 'solid' && theme) {
        el.style.background = theme.dark ? theme.text : '#1C1B19'
        el.style.color = theme.dark ? '#121110' : '#FAFAF8'
      } else if (kind === 'outline' && theme) {
        el.style.borderColor = theme.hairline
        el.style.color = theme.text
      } else if (kind === 'light') {
        el.style.opacity = '1'
      }
    },
  }
}

/* ------------------------------------------------------------------ */
/* Gentle scroll reveal                                                */
/* ------------------------------------------------------------------ */

export function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true)
      return
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true)
          io.disconnect()
        }
      },
      { threshold: 0.12 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: shown ? 1 : 0,
        transform: shown ? 'translateY(0)' : 'translateY(14px)',
        transition: `opacity .8s cubic-bezier(.22,.61,.36,1) ${delay}ms, transform .8s cubic-bezier(.22,.61,.36,1) ${delay}ms`,
      }}
    >
      {children}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Listing card                                                        */
/* ------------------------------------------------------------------ */

export function ListingCard({
  theme,
  listing,
  slug,
  variant = 'grid',
}: {
  theme: SiteTheme
  listing: Listing
  slug: string
  variant?: 'grid' | 'row' | 'carousel'
}) {
  const photo = listing.photos && listing.photos.length > 0 ? listing.photos[0] : null
  const address = [listing.street_address, listing.city, listing.state].filter(Boolean).join(', ')
  const price = formatPrice(listing.price, listing.listing_type)

  const stats = (
    <div className="flex items-center gap-5">
      {listing.bedrooms != null && (
        <span className="flex items-center gap-1.5 text-[12px]" style={{ color: theme.muted }}>
          <Bed className="h-[15px] w-[15px]" strokeWidth={1.5} style={{ color: theme.accent }} />
          {listing.bedrooms} bd
        </span>
      )}
      {listing.bathrooms != null && (
        <span className="flex items-center gap-1.5 text-[12px]" style={{ color: theme.muted }}>
          <Bath className="h-[15px] w-[15px]" strokeWidth={1.5} style={{ color: theme.accent }} />
          {listing.bathrooms} ba
        </span>
      )}
      {listing.area_sqft != null && (
        <span className="flex items-center gap-1.5 text-[12px]" style={{ color: theme.muted }}>
          <Square className="h-[15px] w-[15px]" strokeWidth={1.5} style={{ color: theme.accent }} />
          {listing.area_sqft.toLocaleString()} sqft
        </span>
      )}
    </div>
  )

  const media = (
    <div className={`relative w-full overflow-hidden ${variant === 'row' ? 'sm:w-[280px] sm:shrink-0' : ''}`} style={{ background: theme.raised }}>
      <div className={variant === 'row' ? 'aspect-[4/3] sm:aspect-auto sm:h-full' : 'aspect-[4/3]'}>
        {photo ? (
          <img
            src={photo}
            alt={listing.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-[1400ms] ease-[cubic-bezier(.22,.61,.36,1)] group-hover:scale-[1.045]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center" style={{ background: theme.raised }}>
            <Building2 className="h-10 w-10" strokeWidth={1} style={{ color: theme.faint }} />
          </div>
        )}
      </div>
      <div className="absolute left-3 top-3 flex items-center gap-2">
        <span
          className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em] backdrop-blur-sm"
          style={{ background: 'rgba(28,27,25,0.72)', color: '#FAFAF8', borderRadius: '2px' }}
        >
          {listing.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'}
        </span>
        {listing.is_featured && (
          <span
            className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em]"
            style={{ background: 'rgba(250,250,248,0.92)', color: '#7A6136', borderRadius: '2px' }}
          >
            Featured
          </span>
        )}
      </div>
      {listing.status !== 'available' && (
        <div className="absolute right-3 top-3">
          <span
            className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em]"
            style={{ background: 'rgba(250,250,248,0.92)', color: '#1C1B19', borderRadius: '2px' }}
          >
            {listing.status}
          </span>
        </div>
      )}
    </div>
  )

  if (variant === 'row') {
    return (
      <Link
        href={`/sites/${slug}/listings/${listing.id}`}
        className="group flex flex-col overflow-hidden transition-shadow duration-500 hover:shadow-[0_18px_50px_-24px_rgba(28,27,25,0.28)] sm:flex-row"
        style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}
      >
        {media}
        <div className="flex flex-1 flex-col justify-center gap-3 p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-[20px] font-medium leading-snug" style={{ fontFamily: theme.serifStack, color: theme.text }}>
              {listing.title}
            </h3>
            <span className="shrink-0 text-[18px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.accent }}>
              {price}
            </span>
          </div>
          {address && (
            <p className="flex items-center gap-1.5 text-[12px]" style={{ color: theme.faint }}>
              <MapPin className="h-[13px] w-[13px]" strokeWidth={1.5} style={{ color: theme.accent }} />
              {address}
            </p>
          )}
          {listing.description && (
            <p className="line-clamp-2 max-w-xl text-[13px] leading-[1.7]" style={{ color: theme.muted }}>
              {listing.description}
            </p>
          )}
          <div className="mt-1 flex items-center justify-between border-t pt-4" style={{ borderColor: theme.hairline }}>
            {stats}
            <span className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.accent }}>
              View <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </span>
          </div>
        </div>
      </Link>
    )
  }

  return (
    <Link
      href={`/sites/${slug}/listings/${listing.id}`}
      className="group flex h-full flex-col overflow-hidden transition-all duration-500 hover:-translate-y-1 hover:shadow-[0_24px_60px_-28px_rgba(28,27,25,0.3)]"
      style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}
    >
      {media}
      <div className="flex flex-1 flex-col gap-3 p-6">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[19px] font-medium leading-snug" style={{ fontFamily: theme.serifStack, color: theme.text }}>
            {listing.title}
          </h3>
          <ArrowUpRight
            className="mt-1 h-4 w-4 shrink-0 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            strokeWidth={1.5}
            style={{ color: theme.accent }}
          />
        </div>
        {address && (
          <p className="flex items-center gap-1.5 text-[12px]" style={{ color: theme.faint }}>
            <MapPin className="h-[13px] w-[13px]" strokeWidth={1.5} style={{ color: theme.accent }} />
            {address}
          </p>
        )}
        <div className="mt-auto flex items-center justify-between border-t pt-4" style={{ borderColor: theme.hairline }}>
          <span className="text-[17px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>
            {price}
          </span>
          {stats}
        </div>
      </div>
    </Link>
  )
}

/* ------------------------------------------------------------------ */
/* FAQ accordion                                                       */
/* ------------------------------------------------------------------ */

export function FaqItem({ theme, question, answer }: { theme: SiteTheme; question: string; answer?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ borderBottom: `1px solid ${theme.hairline}` }}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-6 py-6 text-left"
      >
        <span className="text-[17px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>
          {question}
        </span>
        <span
          className="relative h-4 w-4 shrink-0 transition-transform duration-300"
          style={{ transform: open ? 'rotate(45deg)' : 'rotate(0deg)' }}
          aria-hidden
        >
          <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2" style={{ background: theme.accent }} />
          <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2" style={{ background: theme.accent }} />
        </span>
      </button>
      <div
        className="overflow-hidden transition-all duration-500 ease-[cubic-bezier(.22,.61,.36,1)]"
        style={{ maxHeight: open ? '400px' : '0px', opacity: open ? 1 : 0 }}
      >
        <p className="pb-6 pr-10 text-[14px] leading-[1.8]" style={{ color: theme.muted }}>
          {answer}
        </p>
      </div>
    </div>
  )
}
