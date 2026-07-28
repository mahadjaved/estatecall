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

export default function DashboardMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))

  if (fullBleed) {
    return <main className="flex-1 min-h-0 overflow-hidden flex flex-col">{children}</main>
  }

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="container mx-auto p-4 lg:p-8">{children}</div>
    </main>
  )
}
