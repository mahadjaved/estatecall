'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Phone, Menu, X, ArrowUpRight } from 'lucide-react'
import type { Business, Website } from '@/types'
import { type SiteTheme, initials } from './theme'

const NAV_ITEMS = [
  { label: 'Properties', href: 'listings' },
  { label: 'Services', href: '#services' },
  { label: 'About', href: '#about' },
  { label: 'Team', href: '#team' },
  { label: 'Reviews', href: '#reviews' },
  { label: 'Contact', href: '#contact' },
  { label: 'My Estate', href: 'portal' },
]

export default function SiteHeader({
  theme,
  business,
  website,
  slug,
  solid = false,
}: {
  theme: SiteTheme
  business: Business
  website?: Website | null
  slug: string
  /** force the solid (non-transparent) treatment — used on subpages */
  solid?: boolean
}) {
  const [scrolled, setScrolled] = useState(solid)
  const [menuOpen, setMenuOpen] = useState(false)
  const w = website

  useEffect(() => {
    if (solid) {
      setScrolled(true)
      return
    }
    const onScroll = () => setScrolled(window.scrollY > 32)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [solid])

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [menuOpen])

  const transparent = !scrolled && !solid
  const linkColor = transparent ? '#FAFAF8' : theme.text
  const headerBg = transparent ? 'transparent' : theme.dark ? 'rgba(18,17,16,0.88)' : 'rgba(250,250,248,0.9)'
  const siteTitle = w?.site_title || business.name

  const navLink = (href: string, label: string, key: string) => {
    let target = href
    if (href === 'listings') target = '/listings'
    else if (href === 'portal') target = '/portal'
    return (
      <Link
        key={key}
        href={target}
        className="site-link text-[11px] font-medium uppercase tracking-[0.22em] transition-colors duration-300"
        style={{ color: linkColor }}
        onClick={() => setMenuOpen(false)}
      >
        {label}
      </Link>
    )
  }

  return (
    <>
      <header
        className="fixed inset-x-0 top-0 z-50 transition-all duration-500"
        style={{
          background: headerBg,
          backdropFilter: transparent ? 'none' : 'blur(14px)',
          WebkitBackdropFilter: transparent ? 'none' : 'blur(14px)',
          borderBottom: `1px solid ${transparent ? 'transparent' : theme.hairline}`,
        }}
      >
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-6 lg:px-10">
          {/* Brand */}
          <Link href={`/`} className="flex items-center gap-3" aria-label={`${siteTitle} — home`}>
            {w?.logo_url ? (
              <img src={w.logo_url} alt="" className="h-9 w-9 object-contain" style={{ borderRadius: '2px' }} />
            ) : (
              <span
                className="flex h-9 w-9 items-center justify-center text-[13px] font-medium tracking-wide"
                style={{ border: `1px solid ${transparent ? 'rgba(250,250,248,0.5)' : theme.accent}`, color: transparent ? '#FAFAF8' : theme.accent, borderRadius: '2px', fontFamily: theme.serifStack }}
              >
                {initials(siteTitle) || 'E'}
              </span>
            )}
            <span className="hidden text-[17px] font-medium tracking-[0.04em] sm:block" style={{ fontFamily: theme.serifStack, color: linkColor }}>
              {siteTitle}
            </span>
          </Link>

          {/* Desktop nav */}
          <nav className="hidden items-center gap-8 lg:flex" aria-label="Primary">
            {NAV_ITEMS.map((item) => navLink(item.href, item.label, item.label))}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-3">
            {business.phone && (
              <a
                href={`tel:${business.phone}`}
                className="hidden items-center gap-2 px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.18em] transition-all duration-300 md:flex"
                style={{
                  border: `1px solid ${transparent ? 'rgba(250,250,248,0.45)' : theme.hairline}`,
                  color: linkColor,
                  borderRadius: '2px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = theme.accent
                  e.currentTarget.style.color = theme.accent
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = transparent ? 'rgba(250,250,248,0.45)' : theme.hairline
                  e.currentTarget.style.color = linkColor
                }}
              >
                <Phone className="h-3.5 w-3.5" strokeWidth={1.5} />
                {business.phone}
              </a>
            )}
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              className="flex h-10 w-10 items-center justify-center lg:hidden"
              style={{ color: linkColor }}
            >
              <Menu className="h-5 w-5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu overlay */}
      <div
        className="fixed inset-0 z-[60] flex flex-col transition-opacity duration-400 lg:hidden"
        style={{
          background: theme.bg,
          opacity: menuOpen ? 1 : 0,
          pointerEvents: menuOpen ? 'auto' : 'none',
          transition: 'opacity .35s ease',
        }}
        aria-hidden={!menuOpen}
      >
        <div className="flex h-[76px] items-center justify-between px-6" style={{ borderBottom: `1px solid ${theme.hairline}` }}>
          <span className="text-[17px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>
            {siteTitle}
          </span>
          <button onClick={() => setMenuOpen(false)} aria-label="Close menu" className="flex h-10 w-10 items-center justify-center" style={{ color: theme.text }}>
            <X className="h-5 w-5" strokeWidth={1.5} />
          </button>
        </div>
        <nav className="flex flex-1 flex-col justify-center gap-2 px-8" aria-label="Mobile">
          {[{ label: 'Home', href: `/` }, ...NAV_ITEMS.map((i) => ({
            label: i.label,
            href: i.href === 'listings' ? `/listings` : i.href === 'portal' ? `/portal` : `/${i.href}`,
          }))].map((item, i) => (
            <Link
              key={item.label}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              className="group flex items-center justify-between py-3"
              style={{
                opacity: menuOpen ? 1 : 0,
                transform: menuOpen ? 'translateY(0)' : 'translateY(10px)',
                transition: `opacity .5s ease ${120 + i * 60}ms, transform .5s ease ${120 + i * 60}ms`,
              }}
            >
              <span className="text-[26px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>
                {item.label}
              </span>
              <ArrowUpRight className="h-5 w-5 opacity-0 transition-opacity duration-300 group-hover:opacity-100" strokeWidth={1.5} style={{ color: theme.accent }} />
            </Link>
          ))}
        </nav>
        <div className="px-8 pb-10">
          {business.phone && (
            <a href={`tel:${business.phone}`} className="flex items-center gap-2 text-[13px]" style={{ color: theme.muted }}>
              <Phone className="h-4 w-4" strokeWidth={1.5} style={{ color: theme.accent }} /> {business.phone}
            </a>
          )}
        </div>
      </div>
    </>
  )
}
