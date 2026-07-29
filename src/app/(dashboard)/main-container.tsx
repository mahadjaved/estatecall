'use client'

import { usePathname } from 'next/navigation'

/**
 * Routes that render their own full-viewport chrome and must not sit inside
 * the centred, padded dashboard container.
 *
 * The WhatsApp inbox is a faithful WhatsApp Web clone — it needs edge-to-edge
 * width and its own internal panel borders, so the standard page gutter would
 * make it look like a cramped card instead of an app.
 */
const FULL_BLEED_ROUTES = ['/admin/whatsapp', '/admin/website']

/**
 * Routes where the floating header pills are not rendered at all — so no top
 * space is reserved for them either.
 */
const NO_HEADER_ROUTES = ['/admin/whatsapp']

export default function DashboardMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))
  const headerless = NO_HEADER_ROUTES.some((route) => pathname.startsWith(route))

  if (fullBleed) {
    return (
      <main className={`flex-1 min-h-0 overflow-hidden flex flex-col${headerless ? '' : ' pt-16'}`}>
        {children}
      </main>
    )
  }

  // The floating header pills occupy the top ~3rem (pt-3 + h-9); pt-16 keeps
  // content clear of them while it scrolls underneath.
  return (
    <main className="flex-1 overflow-y-auto">
      <div className="container mx-auto px-4 pb-4 pt-16 lg:px-8 lg:pb-8">{children}</div>
    </main>
  )
}
