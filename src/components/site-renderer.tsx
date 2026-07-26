'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  Building2, Bed, Bath, Square, MapPin, Star, Phone, Loader2,
} from 'lucide-react'
import type { Business, Listing, Website, WebsiteTestimonial, WebsiteSection } from '@/types'
import ChatWidget from '@/app/sites/[slug]/chat-widget'

const gradients = [
  'linear-gradient(135deg, #2d5a3d 0%, #1a3a2a 100%)',
  'linear-gradient(135deg, #3b5998 0%, #1a3a5a 100%)',
  'linear-gradient(135deg, #8b5e3c 0%, #5a3a1a 100%)',
  'linear-gradient(135deg, #4a6741 0%, #2d4a2a 100%)',
]

export default function SiteRenderer({ slug }: { slug: string }) {
  const [business, setBusiness] = useState<Business | null>(null)
  const [website, setWebsite] = useState<Website | null>(null)
  const [listings, setListings] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchData() {
      const supabase = createClient()
      const { data: biz } = await supabase.from('businesses').select('*').eq('slug', slug).single()
      if (biz) {
        setBusiness(biz)
        const { data: site } = await supabase.from('websites').select('*').eq('business_id', biz.id).single()
        if (site) setWebsite(site as unknown as Website)
        const { data: list } = await supabase.from('listings').select('*').eq('business_id', biz.id).eq('is_active', true).eq('is_featured', true).order('created_at', { ascending: false }).limit(6)
        setListings((list ?? []) as Listing[])
      }
      setLoading(false)
    }
    fetchData()
  }, [slug])

  useEffect(() => {
    const f = website?.font || 'Inter'
    const id = `font-${f}`
    if (!document.getElementById(id)) {
      const link = document.createElement('link')
      link.id = id
      link.rel = 'stylesheet'
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}:wght@400;500;600;700&display=swap`
      document.head.appendChild(link)
    }
  }, [website?.font])

  if (loading) return <div className="min-h-screen flex items-center justify-center" style={{ background: '#faf9f7' }}><Loader2 className="w-6 h-6 animate-spin" style={{ color: '#1a3a2a' }} /></div>
  if (!business) return <div className="min-h-screen flex items-center justify-center" style={{ background: '#faf9f7' }}><div className="text-center"><h1 className="text-2xl font-bold mb-2">Site Not Found</h1><p className="text-[14px]" style={{ color: '#666' }}>This business page doesn&apos;t exist.</p></div></div>

  const w = website
  const p = w?.primary_color || '#1a3a2a'
  const s = w?.secondary_color || '#16a34a'
  const font = w?.font || 'Inter'
  const template = w?.template || 'clarity'
  const isPulse = template === 'pulse'
  const isSerenity = template === 'serenity'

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

  const bg = isPulse ? '#0f0f10' : '#FAFAF8'
  const textColor = isPulse ? '#f5f2ee' : '#1a1a1a'
  const cardBg = isPulse ? '#161615' : '#ffffff'
  const mutedColor = isPulse ? '#b0aba5' : '#5e5a56'
  const testimonials = (w?.testimonials || []) as WebsiteTestimonial[]
  const services = (w?.services || []) as WebsiteSection[]
  const teamMembers = (w?.team || []) as WebsiteSection[]
  const partners = (w?.partners || []) as WebsiteSection[]
  const faqItems = (w?.faq || []) as WebsiteSection[]

  return (
    <div className="min-h-screen" style={{ background: bg, fontFamily: font }}>
      <header className="sticky top-0 z-50 flex items-center justify-between px-8 lg:px-12 py-5 backdrop-blur-md border-b border-white/10" style={{ background: 'rgba(250,250,248,0.85)' }}>
        <div className="flex items-center gap-3">
          {w?.logo_url ? (
            <img src={w.logo_url} alt="Logo" className="w-9 h-9 rounded-sm object-cover shadow-sm ring-1 ring-black/5" />
          ) : (
            <div className="w-9 h-9 rounded-sm flex items-center justify-center shadow-sm ring-1 ring-black/5" style={{ background: p }}>
              <Star className="w-4 h-4 text-white" fill="white" />
            </div>
          )}
          <span className="text-[18px] font-semibold tracking-tight" style={{ color: textColor, fontFamily: "'Playfair Display', serif" }}>{w?.site_title || business.name}</span>
        </div>
        <nav className="hidden md:flex items-center gap-8">
          {['Services', 'About', 'Team', 'Reviews'].map((item) => (
            <a key={item} href={`#${item.toLowerCase()}`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>{item}</a>
          ))}
          <a href={`/sites/${slug}/listings`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>Listings</a>
          <a href={`/sites/${slug}/portal`} className="text-[13px] font-medium hover:opacity-70 transition-opacity" style={{ color: textColor }}>My Appointments</a>
        </nav>
        <a href={`tel:${business.phone || ''}`} className="hidden sm:flex items-center gap-2 text-[13px] font-semibold px-4 py-2 rounded-full transition-colors hover:shadow-md" style={{ background: p, color: '#fff' }}>
          <Phone className="w-3.5 h-3.5" /> {business.phone || 'Contact'}
        </a>
      </header>

      <section className="px-8 py-16 lg:py-20">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div>
            {w?.hero_badge && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold mb-6" style={{ background: `${p}15`, color: p }}>
                <Star className="w-3 h-3" fill={p} /> {w.hero_badge}
              </div>
            )}
            <h1 className="text-4xl lg:text-6xl font-bold leading-[1.1] mb-6 tracking-tight" style={{ color: textColor, fontFamily: "'Playfair Display', serif" }}>
              {w?.hero_heading || 'Premium Real Estate, Exceptional Service'}
            </h1>
            <p className="text-[15px] leading-relaxed mb-8 max-w-md" style={{ color: mutedColor }}>
              {w?.hero_subheading || 'We help buyers, sellers, and investors find their perfect property.'}
            </p>
            <div className="flex items-center gap-3 mb-10">
              <a href="#contact" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-[13px] font-semibold text-white transition-all hover:shadow-lg" style={{ background: p }}>Book a Viewing</a>
              <a href="#services" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-[13px] font-semibold transition-all border" style={{ color: p, borderColor: p }}>View Services</a>
            </div>
            <div className="flex items-center gap-10">
              {[{ value: '15+', label: 'Years Experience' }, { value: '3k+', label: 'Happy Clients' }, { value: '98%', label: 'Satisfaction' }].map((stat) => (
                <div key={stat.label}><div className="text-2xl font-bold" style={{ color: p }}>{stat.value}</div><div className="text-[11px] mt-0.5" style={{ color: '#888' }}>{stat.label}</div></div>
              ))}
            </div>
          </div>
          <div className="relative">
            <div className="rounded-2xl overflow-hidden shadow-2xl" style={{ aspectRatio: '4/3', background: gradients[0] }}>
              <div className="w-full h-full flex items-center justify-center"><Building2 className="w-24 h-24 text-white/20" /></div>
            </div>
            <div className="absolute -top-4 -right-4 rounded-xl p-4 shadow-lg" style={{ background: cardBg, minWidth: '180px' }}>
              <div className="flex items-center gap-2 mb-1">
                <div className="w-5 h-5 rounded-full flex items-center justify-center" style={{ background: s }}><Star className="w-3 h-3 text-white" fill="white" /></div>
                <div><div className="text-[12px] font-bold" style={{ color: textColor }}>AI Chat Care</div><div className="text-[10px]" style={{ color: '#888' }}>24/7 instant guidance</div></div>
              </div>
            </div>
            <div className="absolute -bottom-4 -left-4 rounded-xl px-5 py-3 shadow-lg" style={{ background: p }}>
              <div className="text-[28px] font-bold text-white">A+</div><div className="text-[10px] text-white/70">Accreditation</div>
            </div>
          </div>
        </div>
      </section>

      {w?.about_text && (
        <section id="about" className="py-16 px-8" style={{ background: cardBg }}>
          <div className="max-w-4xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: p }}>About Us</p>
            <h2 className="text-3xl font-bold mb-6" style={{ color: textColor }}>{w?.about_heading || 'About Us'}</h2>
            <p className="text-[15px] leading-relaxed max-w-2xl mx-auto" style={{ color: mutedColor }}>{w.about_text}</p>
          </div>
        </section>
      )}

      {listings.length > 0 && (
        <section id="listings" className="py-16 px-8" style={{ background: cardBg }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: p }}>Browse Properties</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>Featured Listings</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {listings.map((listing, i) => (
                <div key={listing.id} className="rounded-xl overflow-hidden text-left transition-all hover:shadow-lg" style={{ background: bg }}>
                  <div className="h-40 w-full" style={{ background: gradients[i % gradients.length] }}>
                    <div className="w-full h-full flex items-center justify-center"><Building2 className="w-12 h-12 text-white/20" /></div>
                  </div>
                  <div className="p-4">
                    <div className="flex items-center gap-1.5 mb-1">
                      {listing.is_featured && <Star className="w-3 h-3" style={{ color: '#f59e0b' }} fill="#f59e0b" />}
                      <span className="text-[14px] font-bold" style={{ color: textColor }}>{listing.title}</span>
                    </div>
                    {(listing.street_address || listing.city) && (
                      <div className="flex items-center gap-1 mb-2"><MapPin className="w-3 h-3" style={{ color: '#888' }} /><span className="text-[11px]" style={{ color: '#888' }}>{[listing.street_address, listing.city, listing.state].filter(Boolean).join(', ')}</span></div>
                    )}
                    <div className="flex items-center gap-3 mb-3">
                      {listing.bedrooms != null && <span className="flex items-center gap-1 text-[11px]" style={{ color: '#666' }}><Bed className="w-3 h-3" />{listing.bedrooms}</span>}
                      {listing.bathrooms != null && <span className="flex items-center gap-1 text-[11px]" style={{ color: '#666' }}><Bath className="w-3 h-3" />{listing.bathrooms}</span>}
                      {listing.area_sqft != null && <span className="flex items-center gap-1 text-[11px]" style={{ color: '#666' }}><Square className="w-3 h-3" />{listing.area_sqft.toLocaleString()} sqft</span>}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[16px] font-bold" style={{ color: p }}>{listing.price ? `$${listing.price.toLocaleString()}` : 'TBD'}{listing.listing_type === 'for_rent' && <span className="text-[11px] font-normal">/mo</span>}</span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full" style={{ background: `${p}15`, color: p }}>{listing.listing_type === 'for_sale' ? 'For Sale' : 'For Rent'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {services.length > 0 && (
        <section id="services" className="py-16 px-8" style={{ background: bg }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: p }}>What We Offer</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>{w?.services_heading || 'Our Specialties'}</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {services.map((svc, i) => (
                <div key={i} className="text-left p-6 rounded-xl" style={{ background: cardBg }}>
                  <h3 className="text-[15px] font-bold mb-2" style={{ color: textColor }}>{svc.title}</h3>
                  <p className="text-[13px] leading-relaxed" style={{ color: mutedColor }}>{svc.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {testimonials.length > 0 && (
        <section id="reviews" className="py-16 px-8" style={{ background: cardBg }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: p }}>Testimonials</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>What Our Clients Say</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {testimonials.map((review, i) => (
                <div key={i} className="p-6 rounded-xl" style={{ background: bg }}>
                  <div className="flex gap-0.5 mb-3">{[1, 2, 3, 4, 5].map((j) => <Star key={j} className="w-4 h-4" style={{ color: p }} fill={p} />)}</div>
                  <p className="text-[13px] leading-relaxed mb-4" style={{ color: mutedColor }}>&ldquo;{review.text}&rdquo;</p>
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold text-white" style={{ background: p }}>{review.name.split(' ').map((n) => n[0]).join('')}</div>
                    <div><div className="text-[12px] font-semibold" style={{ color: textColor }}>{review.name}</div><div className="text-[11px]" style={{ color: '#888' }}>{review.role}</div></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {teamMembers.length > 0 && (
        <section id="team" className="py-16 px-8" style={{ background: bg }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: p }}>Our People</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>Meet the Team</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {teamMembers.map((member, i) => (
                <div key={i} className="text-center">
                  <div className="w-20 h-20 rounded-full mx-auto mb-3 flex items-center justify-center text-[24px] font-bold text-white" style={{ background: ['#2d5a3d', '#3b5998', '#8b5e3c', '#4a6741', '#6b4c8a', '#8a4c6c'][i % 6] }}>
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

      {partners.length > 0 && (
        <section id="partners" className="py-16 px-8" style={{ background: cardBg }}>
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color: p }}>Our Network</p>
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>Partners & Lenders</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {partners.map((partner, i) => (
                <div key={i} className="p-5 rounded-xl text-center" style={{ background: bg }}>
                  <div className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center text-[14px] font-bold text-white" style={{ background: p }}>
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

      {faqItems.length > 0 && (
        <section id="faq" className="py-16 px-8" style={{ background: bg }}>
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-3xl font-bold mb-10" style={{ color: textColor }}>FAQ</h2>
            <div className="space-y-4 text-left">
              {faqItems.map((item, i) => (
                <div key={i} className="p-5 rounded-xl" style={{ background: cardBg }}>
                  <h3 className="text-[14px] font-bold mb-1" style={{ color: textColor }}>{item.title}</h3>
                  <p className="text-[13px]" style={{ color: mutedColor }}>{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section id="contact" className="py-16 px-8" style={{ background: cardBg }}>
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl font-bold mb-4" style={{ color: textColor }}>{w?.contact_heading || 'Get In Touch'}</h2>
          <p className="text-[14px] mb-8" style={{ color: mutedColor }}>{w?.contact_text || 'We would love to hear from you.'}</p>
          {business.phone && <p className="text-[16px] font-semibold mb-4" style={{ color: p }}>{business.phone}</p>}
          {business.email && <p className="text-[14px]" style={{ color: mutedColor }}>{business.email}</p>}
        </div>
      </section>

      <footer className="py-8 px-8 border-t" style={{ borderColor: isPulse ? '#333' : '#e5e5e5', background: 'transparent' }}>
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <span className="text-[12px]" style={{ color: mutedColor }}>Powered by EstateCall AI</span>
          <span className="text-[12px]" style={{ color: mutedColor }}>&copy; {new Date().getFullYear()} {w?.footer_text || 'All rights reserved'}</span>
        </div>
      </footer>

      <ChatWidget
        businessName={business.name}
        businessSlug={slug}
        primaryColor={p}
        secondaryColor={s}
        isPulse={isPulse}
        cardBg={cardBg}
        textColor={textColor}
        font={font}
      />
    </div>
  )
}
