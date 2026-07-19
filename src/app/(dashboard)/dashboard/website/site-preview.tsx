'use client'

import { useEffect } from 'react'
import { Building2, Bed, Bath, Square, MapPin, Star } from 'lucide-react'
import type { Listing, Website, WebsiteTestimonial, WebsiteSection } from '@/types'

interface Props {
  website: Website
  businessName: string
  businessSlug: string
  listings: Listing[]
}

const gradients = [
  'linear-gradient(135deg, #2d5a3d 0%, #1a3a2a 100%)',
  'linear-gradient(135deg, #3b5998 0%, #1a3a5a 100%)',
  'linear-gradient(135deg, #8b5e3c 0%, #5a3a1a 100%)',
  'linear-gradient(135deg, #4a6741 0%, #2d4a2a 100%)',
]

const teamGradients = ['#2d5a3d', '#3b5998', '#8b5e3c', '#4a6741', '#6b4c8a', '#8a4c6c']

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return result ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16) } : null
}

function withAlpha(hex: string, alpha: number) {
  const rgb = hexToRgb(hex)
  return rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})` : hex
}

function lighten(hex: string, amount: number): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return hex
  const r = Math.min(255, rgb.r + amount)
  const g = Math.min(255, rgb.g + amount)
  const b = Math.min(255, rgb.b + amount)
  return `rgb(${r}, ${g}, ${b})`
}

function darken(hex: string, amount: number): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return hex
  const r = Math.max(0, rgb.r - amount)
  const g = Math.max(0, rgb.g - amount)
  const b = Math.max(0, rgb.b - amount)
  return `rgb(${r}, ${g}, ${b})`
}

export default function SitePreview({ website, businessName, businessSlug, listings }: Props) {
  const p = website.primary_color
  const s = website.secondary_color
  const testimonials = (website.testimonials || []) as WebsiteTestimonial[]
  const services = (website.services || []) as WebsiteSection[]
  const teamMembers = (website.team || []) as WebsiteSection[]
  const partners = (website.partners || []) as WebsiteSection[]
  const faq = (website.faq || []) as WebsiteSection[]

  const isPulse = website.template === 'pulse'
  const isSerenity = website.template === 'serenity'

  const bgColor = isPulse ? darken(p, 180) : isSerenity ? lighten(p, 230) : lighten(p, 235)
  const textColor = isPulse ? '#ffffff' : darken(p, 160)
  const cardColor = isPulse ? darken(p, 140) : isSerenity ? lighten(p, 240) : '#ffffff'
  const mutedColor = isPulse ? '#bbbbbb' : '#666666'

  const googleFontsUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(website.font)}:wght@400;500;600;700&display=swap`

  useEffect(() => {
    const id = `font-${website.font}`
    if (!document.getElementById(id)) {
      const link = document.createElement('link')
      link.id = id
      link.rel = 'stylesheet'
      link.href = googleFontsUrl
      document.head.appendChild(link)
    }
  }, [website.font, googleFontsUrl])

  return (
    <div className="min-h-full" style={{ background: bgColor, fontFamily: `'${website.font}', sans-serif` }}>
      {/* Header */}
      <header className="flex items-center justify-between px-8 py-4" style={{ background: 'transparent' }}>
        <div className="flex items-center gap-2">
          {website.logo_url ? (
            <img src={website.logo_url} alt="Logo" className="w-8 h-8 rounded-full object-cover" />
          ) : (
            <div className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: s }}>
              <Star className="w-4 h-4 text-white" fill="white" />
            </div>
          )}
          <span className="text-[17px] font-bold" style={{ color: textColor }}>{website.site_title || businessName}</span>
        </div>
        <nav className="hidden md:flex items-center gap-8">
          {['Services', 'About', 'Team', 'Reviews'].map((item) => (
            <a key={item} href={`#${item.toLowerCase()}`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>
              {item}
            </a>
          ))}
          <a href={`/sites/${businessSlug}/listings`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>
            Listings
          </a>
          <a href={`/sites/${businessSlug}/portal`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>
            My Appointments
          </a>
        </nav>
        <span className="text-[13px] font-semibold px-4 py-2 rounded-full" style={{ background: s, color: '#fff' }}>Contact</span>
      </header>

      {/* Hero */}
      <section className="px-8 py-16 lg:py-20">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div>
            {website.hero_badge && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold mb-6" style={{ background: withAlpha(s, 0.15), color: s }}>
                <Star className="w-3 h-3" fill={s} /> {website.hero_badge}
              </div>
            )}
            <h1 className="text-4xl lg:text-5xl font-bold leading-tight mb-5" style={{ color: textColor }}>
              {website.hero_heading || 'Premium Real Estate, Exceptional Service'}
            </h1>
            <p className="text-[15px] leading-relaxed mb-8 max-w-md" style={{ color: mutedColor }}>
              {website.hero_subheading || 'We help buyers, sellers, and investors find their perfect property.'}
            </p>
            <div className="flex items-center gap-3 mb-10">
              <a href="#contact" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-[13px] font-semibold text-white transition-all hover:shadow-lg" style={{ background: p }}>Book a Viewing</a>
              <a href="#services" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-[13px] font-semibold transition-all border" style={{ color: p, borderColor: p }}>View Services</a>
            </div>
            <div className="flex items-center gap-10">
              {[{ value: '15+', label: 'Years Experience' }, { value: '3k+', label: 'Happy Clients' }, { value: '98%', label: 'Satisfaction' }].map((stat) => (
                <div key={stat.label}>
                  <div className="text-2xl font-bold" style={{ color: p }}>{stat.value}</div>
                  <div className="text-[11px] mt-0.5" style={{ color: mutedColor }}>{stat.label}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="relative">
            <div className="rounded-2xl overflow-hidden shadow-2xl" style={{ aspectRatio: '4/3', background: `linear-gradient(135deg, ${p} 0%, ${darken(p, 40)} 100%)` }}>
              <div className="w-full h-full flex items-center justify-center"><Building2 className="w-24 h-24 text-white/20" /></div>
            </div>
            <div className="absolute -top-4 -right-4 rounded-xl p-4 shadow-lg" style={{ background: cardColor, minWidth: '180px' }}>
              <div className="flex items-center gap-2 mb-1">
                <div className="w-5 h-5 rounded-full flex items-center justify-center" style={{ background: s }}>
                  <Star className="w-3 h-3 text-white" fill="white" />
                </div>
                <div>
                  <div className="text-[12px] font-bold" style={{ color: textColor }}>AI Chat Care</div>
                  <div className="text-[10px]" style={{ color: mutedColor }}>24/7 instant property guidance</div>
                </div>
              </div>
            </div>
            <div className="absolute -bottom-4 -left-4 rounded-xl px-5 py-3 shadow-lg" style={{ background: p }}>
              <div className="text-[28px] font-bold text-white">A+</div>
              <div className="text-[10px] text-white/70">Accreditation Rating</div>
            </div>
          </div>
        </div>
      </section>

      {/* About */}
      {website.about_text && (
        <section id="about" className="py-16 px-8" style={{ background: cardColor }}>
          <div className="max-w-4xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>About Us</p>
            <h2 className="text-3xl font-bold mb-6" style={{ color: textColor }}>{website.about_heading || 'About Us'}</h2>
            <p className="text-[15px] leading-relaxed max-w-2xl mx-auto" style={{ color: mutedColor }}>{website.about_text}</p>
          </div>
        </section>
      )}

      {/* Listings */}
      {listings.length > 0 && (
        <section id="listings" className="py-16 px-8" style={{ background: bgColor }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>Browse Properties</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>Featured Listings</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {listings.slice(0, 6).map((listing, i) => (
                <div key={listing.id} className="rounded-xl overflow-hidden text-left transition-all hover:shadow-lg" style={{ background: cardColor }}>
                  <div className="h-40 w-full" style={{ background: `linear-gradient(135deg, ${lighten(p, i * 20)} 0%, ${darken(p, i * 10)} 100%)` }}>
                    <div className="w-full h-full flex items-center justify-center"><Building2 className="w-12 h-12 text-white/20" /></div>
                  </div>
                  <div className="p-4">
                    <div className="flex items-center gap-1.5 mb-1">
                      {listing.is_featured && <Star className="w-3 h-3" style={{ color: '#f59e0b' }} fill="#f59e0b" />}
                      <span className="text-[14px] font-bold" style={{ color: textColor }}>{listing.title}</span>
                    </div>
                    {(listing.street_address || listing.city) && (
                      <div className="flex items-center gap-1 mb-2">
                        <MapPin className="w-3 h-3" style={{ color: mutedColor }} />
                        <span className="text-[11px]" style={{ color: mutedColor }}>
                          {[listing.street_address, listing.city, listing.state].filter(Boolean).join(', ')}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-3 mb-3">
                      {listing.bedrooms != null && <span className="flex items-center gap-1 text-[11px]" style={{ color: mutedColor }}><Bed className="w-3 h-3" />{listing.bedrooms}</span>}
                      {listing.bathrooms != null && <span className="flex items-center gap-1 text-[11px]" style={{ color: mutedColor }}><Bath className="w-3 h-3" />{listing.bathrooms}</span>}
                      {listing.area_sqft != null && <span className="flex items-center gap-1 text-[11px]" style={{ color: mutedColor }}><Square className="w-3 h-3" />{listing.area_sqft.toLocaleString()} sqft</span>}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[16px] font-bold" style={{ color: s }}>
                        {listing.price ? `$${listing.price.toLocaleString()}` : 'TBD'}
                        {listing.listing_type === 'for_rent' && <span className="text-[11px] font-normal">/mo</span>}
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full" style={{ background: withAlpha(s, 0.15), color: s }}>
                        {listing.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Services */}
      {services.length > 0 && (
        <section id="services" className="py-16 px-8" style={{ background: cardColor }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>What We Offer</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>{website.services_heading || 'Our Specialties'}</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {services.map((svc, i) => (
                <div key={i} className="text-left p-6 rounded-xl" style={{ background: bgColor }}>
                  <h3 className="text-[15px] font-bold mb-2" style={{ color: textColor }}>{svc.title}</h3>
                  <p className="text-[13px] leading-relaxed" style={{ color: mutedColor }}>{svc.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Team */}
      {teamMembers.length > 0 && (
        <section id="team" className="py-16 px-8" style={{ background: bgColor }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>Our People</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>Meet the Team</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {teamMembers.map((member, i) => (
                <div key={i} className="text-center">
                  <div className="w-20 h-20 rounded-full mx-auto mb-3 flex items-center justify-center text-[24px] font-bold text-white" style={{ background: teamGradients[i % teamGradients.length] }}>
                    {member.title.split(' ').map((n) => n[0]).join('').slice(0, 2)}
                  </div>
                  <h3 className="text-[14px] font-bold" style={{ color: textColor }}>{member.title}</h3>
                  <p className="text-[12px]" style={{ color: mutedColor }}>{member.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Testimonials */}
      {testimonials.length > 0 && (
        <section id="reviews" className="py-16 px-8" style={{ background: cardColor }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>Testimonials</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>What Our Clients Say</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {testimonials.map((review, i) => (
                <div key={i} className="p-6 rounded-xl" style={{ background: bgColor }}>
                  <div className="flex gap-0.5 mb-3">
                    {[1, 2, 3, 4, 5].map((j) => (
                      <Star key={j} className="w-4 h-4" style={{ color: s }} fill={s} />
                    ))}
                  </div>
                  <p className="text-[13px] leading-relaxed mb-4" style={{ color: mutedColor }}>&ldquo;{review.text}&rdquo;</p>
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold text-white" style={{ background: s }}>
                      {review.name.split(' ').map((n) => n[0]).join('')}
                    </div>
                    <div>
                      <div className="text-[12px] font-semibold" style={{ color: textColor }}>{review.name}</div>
                      <div className="text-[11px]" style={{ color: mutedColor }}>{review.role}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Partners */}
      {partners.length > 0 && (
        <section id="partners" className="py-16 px-8" style={{ background: bgColor }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>Our Network</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>Partners & Lenders</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {partners.map((partner, i) => (
                <div key={i} className="p-5 rounded-xl text-center" style={{ background: cardColor }}>
                  <div className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center text-[14px] font-bold text-white" style={{ background: s }}>
                    {partner.title.split(' ').map((n) => n[0]).join('').slice(0, 2)}
                  </div>
                  <h3 className="text-[13px] font-bold" style={{ color: textColor }}>{partner.title}</h3>
                  {partner.description && <p className="text-[11px] mt-1" style={{ color: mutedColor }}>{partner.description}</p>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      {faq.length > 0 && (
        <section id="faq" className="py-16 px-8" style={{ background: cardColor }}>
          <div className="max-w-3xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>FAQ</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>Frequently Asked Questions</h2>
            <div className="space-y-4 text-left">
              {faq.map((item, i) => (
                <div key={i} className="p-5 rounded-xl" style={{ background: bgColor }}>
                  <h3 className="text-[14px] font-bold mb-1" style={{ color: textColor }}>{item.title}</h3>
                  <p className="text-[13px]" style={{ color: mutedColor }}>{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Contact */}
      <section id="contact" className="py-16 px-8" style={{ background: cardColor }}>
        <div className="max-w-3xl mx-auto text-center">
          <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: s }}>{website.contact_heading || 'Contact Us'}</p>
          <h2 className="text-3xl font-bold mb-4" style={{ color: textColor }}>Get In Touch</h2>
          <p className="text-[14px] mb-8" style={{ color: mutedColor }}>{website.contact_text || 'We would love to hear from you.'}</p>
          <div className="flex items-center justify-center gap-4">
            <a href={`/sites/${businessSlug}/portal`} className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full text-[13px] font-semibold text-white" style={{ background: p }}>Book a Viewing</a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-8 px-8 border-t" style={{ borderColor: isPulse ? '#333' : '#e5e5e5', background: 'transparent' }}>
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <span className="text-[12px]" style={{ color: mutedColor }}>Powered by EstateCall AI</span>
          <span className="text-[12px]" style={{ color: mutedColor }}>&copy; {new Date().getFullYear()} {website.footer_text || 'All rights reserved'}</span>
        </div>
      </footer>
    </div>
  )
}
