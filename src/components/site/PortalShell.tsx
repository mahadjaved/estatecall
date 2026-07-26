'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { Business, Website } from '@/types'
import { type SiteTheme, getSiteTheme, useSiteFonts, initials } from './theme'
import { SiteStyles } from './primitives'

interface Ctx {
  theme: SiteTheme
  business: Business
  website: Website | null
  slug: string
}

/**
 * Shared chrome for the client portal pages (appointments, support, auth) —
 * keeps the portal visually consistent with the Atelier public site.
 */
export default function PortalShell({
  slug,
  children,
  headerRight,
  wide = false,
}: {
  slug: string
  children: (ctx: Ctx) => ReactNode
  headerRight?: (ctx: Ctx) => ReactNode
  wide?: boolean
}) {
  const [business, setBusiness] = useState<Business | null>(null)
  const [website, setWebsite] = useState<Website | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchBiz() {
      const supabase = createClient()
      const { data: biz } = await supabase.from('businesses').select('*').eq('slug', slug).single()
      if (biz) {
        setBusiness(biz)
        const { data: site } = await supabase.from('websites').select('*').eq('business_id', biz.id).single()
        if (site) setWebsite(site as unknown as Website)
      }
      setLoading(false)
    }
    fetchBiz()
  }, [slug])

  const theme = getSiteTheme(website)
  useSiteFonts(theme)

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: '#9A7B4F' }} strokeWidth={1.5} />
      </div>
    )
  }

  if (!business) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[14px]" style={{ background: '#FAFAF8', color: '#6B675F' }}>
        Site not found
      </div>
    )
  }

  const ctx: Ctx = { theme, business, website, slug }
  const siteTitle = website?.site_title || business.name

  return (
    <div className="site-page flex min-h-screen flex-col" style={{ background: theme.bg, fontFamily: theme.bodyStack, ['--site-accent' as string]: theme.accent, ['--site-accent-soft' as string]: theme.accentSoft, ['--site-faint' as string]: theme.faint } as React.CSSProperties}>
      <SiteStyles />
      <header style={{ borderBottom: `1px solid ${theme.hairline}`, background: theme.surface }}>
        <div className={`mx-auto flex h-[68px] items-center justify-between px-6 ${wide ? 'max-w-5xl' : 'max-w-3xl'}`}>
          <div className="flex items-center gap-5">
            <Link href={`/sites/${slug}`} className="flex items-center gap-3" aria-label={`${siteTitle} — home`}>
              {website?.logo_url ? (
                <img src={website.logo_url} alt="" className="h-8 w-8 object-contain" style={{ borderRadius: '2px' }} />
              ) : (
                <span
                  className="flex h-8 w-8 items-center justify-center text-[12px]"
                  style={{ border: `1px solid ${theme.accent}`, color: theme.accent, borderRadius: '2px', fontFamily: theme.serifStack }}
                >
                  {initials(siteTitle) || 'E'}
                </span>
              )}
              <span className="hidden text-[16px] font-medium sm:block" style={{ fontFamily: theme.serifStack, color: theme.text }}>
                {siteTitle}
              </span>
            </Link>
            <span aria-hidden className="h-4 w-px" style={{ background: theme.hairline }} />
            <Link href={`/sites/${slug}`} className="site-link text-[11px] font-medium uppercase tracking-[0.18em]" style={{ color: theme.faint }}>
              ← Back to site
            </Link>
          </div>
          {headerRight?.(ctx)}
        </div>
      </header>

      <main className={`mx-auto w-full flex-1 px-6 py-12 ${wide ? 'max-w-5xl' : 'max-w-3xl'}`}>{children(ctx)}</main>

      <footer style={{ borderTop: `1px solid ${theme.hairline}` }}>
        <div className={`mx-auto flex items-center justify-between px-6 py-5 text-[11px] tracking-[0.1em] ${wide ? 'max-w-5xl' : 'max-w-3xl'}`} style={{ color: theme.faint }}>
          <span>Powered by EstateCall</span>
          <span>© {new Date().getFullYear()} {siteTitle}</span>
        </div>
      </footer>
    </div>
  )
}
