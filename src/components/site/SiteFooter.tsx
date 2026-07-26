'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Check, Instagram, Facebook, Linkedin, Youtube, MapPin, Phone, Mail } from 'lucide-react'
import type { Business, Website } from '@/types'
import { type SiteTheme, initials } from './theme'

export default function SiteFooter({
  theme,
  business,
  website,
  slug,
}: {
  theme: SiteTheme
  business: Business
  website?: Website | null
  slug: string
}) {
  const w = website
  const social = (w?.social || {}) as { instagram?: string; facebook?: string; linkedin?: string; youtube?: string }
  const [email, setEmail] = useState('')
  const [subscribed, setSubscribed] = useState(false)
  const [error, setError] = useState('')

  function subscribe(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.')
      return
    }
    setError('')
    setSubscribed(true)
    setEmail('')
  }

  const siteTitle = w?.site_title || business.name
  const socialLinks = [
    { key: 'instagram', url: social.instagram, Icon: Instagram, label: 'Instagram' },
    { key: 'facebook', url: social.facebook, Icon: Facebook, label: 'Facebook' },
    { key: 'linkedin', url: social.linkedin, Icon: Linkedin, label: 'LinkedIn' },
    { key: 'youtube', url: social.youtube, Icon: Youtube, label: 'YouTube' },
  ].filter((s) => s.url)

  const linkClass = 'site-link text-[12px] tracking-[0.08em] transition-colors duration-300'

  return (
    <footer style={{ background: theme.dark ? '#0D0C0B' : '#141310', color: '#F2EFE9' }}>
      {/* Newsletter band */}
      <div style={{ borderBottom: '1px solid rgba(242,239,233,0.1)' }}>
        <div className="mx-auto grid max-w-7xl gap-10 px-6 py-16 lg:grid-cols-2 lg:items-center lg:px-10">
          <div>
            <p className="mb-4 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.28em]" style={{ color: theme.accent }}>
              <span aria-hidden className="inline-block h-px w-8" style={{ background: theme.accent, opacity: 0.6 }} />
              The Private List
            </p>
            <h3 className="text-[28px] font-medium leading-[1.2] sm:text-[34px]" style={{ fontFamily: theme.serifStack }}>
              Off-market opportunities, quietly delivered.
            </h3>
          </div>
          <div>
            {subscribed ? (
              <div className="flex items-center gap-3 py-4 text-[13px]" style={{ color: '#B9B3A8' }}>
                <Check className="h-4 w-4" strokeWidth={1.5} style={{ color: theme.accent }} />
                Thank you. You&rsquo;re on the list — expect considered correspondence only.
              </div>
            ) : (
              <form onSubmit={subscribe} noValidate>
                <div className="flex items-end gap-0" style={{ borderBottom: '1px solid rgba(242,239,233,0.3)' }}>
                  <label htmlFor="footer-newsletter" className="sr-only">
                    Email address
                  </label>
                  <input
                    id="footer-newsletter"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      setError('')
                    }}
                    placeholder="Your email address"
                    className="w-full bg-transparent py-4 text-[14px] text-[#F2EFE9] outline-none placeholder:text-[#6E6A63]"
                  />
                  <button
                    type="submit"
                    className="flex shrink-0 items-center gap-2 py-4 pl-4 text-[11px] font-medium uppercase tracking-[0.2em] transition-colors duration-300 hover:opacity-70"
                    style={{ color: theme.accent }}
                  >
                    Subscribe <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </div>
                {error && (
                  <p className="mt-2 text-[12px]" style={{ color: '#C98B8B' }}>
                    {error}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Main footer */}
      <div className="mx-auto grid max-w-7xl gap-12 px-6 py-16 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr] lg:px-10">
        <div>
          <div className="mb-5 flex items-center gap-3">
            {w?.logo_url ? (
              <img src={w.logo_url} alt="" className="h-9 w-9 object-contain" style={{ borderRadius: '2px' }} />
            ) : (
              <span
                className="flex h-9 w-9 items-center justify-center text-[13px]"
                style={{ border: `1px solid ${theme.accent}`, color: theme.accent, borderRadius: '2px', fontFamily: theme.serifStack }}
              >
                {initials(siteTitle) || 'E'}
              </span>
            )}
            <span className="text-[18px] font-medium tracking-[0.04em]" style={{ fontFamily: theme.serifStack }}>
              {siteTitle}
            </span>
          </div>
          <p className="max-w-xs text-[13px] leading-[1.8] text-[#A8A29A]">
            {w?.site_description || 'A boutique real estate practice devoted to exceptional properties and discreet, personal service.'}
          </p>
          {socialLinks.length > 0 && (
            <div className="mt-6 flex items-center gap-4">
              {socialLinks.map(({ key, url, Icon, label }) => (
                <a
                  key={key}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className="flex h-9 w-9 items-center justify-center transition-colors duration-300"
                  style={{ border: '1px solid rgba(242,239,233,0.18)', borderRadius: '2px', color: '#A8A29A' }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = theme.accent
                    e.currentTarget.style.color = theme.accent
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'rgba(242,239,233,0.18)'
                    e.currentTarget.style.color = '#A8A29A'
                  }}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.25} />
                </a>
              ))}
            </div>
          )}
        </div>

        <nav aria-label="Explore">
          <h4 className="mb-5 text-[11px] font-medium uppercase tracking-[0.28em] text-[#6E6A63]">Explore</h4>
          <ul className="space-y-3">
            {[
              { label: 'Properties', href: `/sites/${slug}/listings` },
              { label: 'Services', href: `/sites/${slug}#services` },
              { label: 'About', href: `/sites/${slug}#about` },
              { label: 'Reviews', href: `/sites/${slug}#reviews` },
              { label: 'Client Portal', href: `/sites/${slug}/portal` },
            ].map((l) => (
              <li key={l.label}>
                <Link href={l.href} className={linkClass} style={{ color: '#B9B3A8' }}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Contact">
          <h4 className="mb-5 text-[11px] font-medium uppercase tracking-[0.28em] text-[#6E6A63]">Contact</h4>
          <ul className="space-y-3 text-[12px] tracking-[0.08em] text-[#B9B3A8]">
            {business.address && (
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.25} style={{ color: theme.accent }} />
                {business.address}
              </li>
            )}
            {business.phone && (
              <li>
                <a href={`tel:${business.phone}`} className={linkClass} style={{ color: '#B9B3A8' }}>
                  <span className="inline-flex items-center gap-2.5">
                    <Phone className="h-3.5 w-3.5" strokeWidth={1.25} style={{ color: theme.accent }} /> {business.phone}
                  </span>
                </a>
              </li>
            )}
            {business.email && (
              <li>
                <a href={`mailto:${business.email}`} className={linkClass} style={{ color: '#B9B3A8' }}>
                  <span className="inline-flex items-center gap-2.5">
                    <Mail className="h-3.5 w-3.5" strokeWidth={1.25} style={{ color: theme.accent }} /> {business.email}
                  </span>
                </a>
              </li>
            )}
          </ul>
          <p className="mt-5 text-[11px] uppercase tracking-[0.18em] text-[#6E6A63]">Mon – Sat · 9:00 – 18:00</p>
        </nav>

        <div>
          <h4 className="mb-5 text-[11px] font-medium uppercase tracking-[0.28em] text-[#6E6A63]">Office</h4>
          <p className="text-[13px] leading-[1.9] text-[#A8A29A]">
            Private viewings are available by appointment, seven days a week. Our concierge responds within one business day.
          </p>
          <Link
            href={`/sites/${slug}/chat`}
            className="site-link mt-6 inline-block text-[11px] font-medium uppercase tracking-[0.22em]"
            style={{ color: theme.accent }}
          >
            Speak with our AI Concierge
          </Link>
        </div>
      </div>

      {/* Legal bar */}
      <div style={{ borderTop: '1px solid rgba(242,239,233,0.1)' }}>
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-6 py-6 text-[11px] tracking-[0.12em] text-[#6E6A63] sm:flex-row lg:px-10">
          <p>
            © {new Date().getFullYear()} {siteTitle}. {w?.footer_text || 'All rights reserved.'}
          </p>
          <div className="flex items-center gap-6">
            <span className="cursor-default transition-colors hover:text-[#A8A29A]">Privacy</span>
            <span className="cursor-default transition-colors hover:text-[#A8A29A]">Terms</span>
            <span className="cursor-default transition-colors hover:text-[#A8A29A]">Fair Housing</span>
            <span className="text-[#4A463F]">·</span>
            <span>Powered by EstateCall</span>
          </div>
        </div>
      </div>
    </footer>
  )
}
