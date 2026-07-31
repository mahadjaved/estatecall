'use client'

import { usePathname } from 'next/navigation'
import { useSidebarCollapsed } from '@/hooks/use-sidebar-collapsed'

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
  const collapsed = useSidebarCollapsed()
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))
  const headerless = NO_HEADER_ROUTES.some((route) => pathname.startsWith(route))

  if (fullBleed) {
    return (
      <main className={`flex-1 min-h-0 overflow-hidden flex flex-col${headerless ? '' : ' pt-16'}`}>
        {children}
      </main>
    )
  }

  // When the sidebar is collapsed into a narrow rail, the page content left-
  // aligns with a 12px gap so the gutter matches the sidebar's own 12px margins
  // (top / left / bottom). When the sidebar is open the container is unchanged
  // — centred with its usual padding — so the open-state layout is not affected.
  //
  // The floating header pills occupy the top ~3rem (pt-3 + h-9); pt-16 keeps
  // content clear of them while it scrolls underneath.
  return (
    <main className="flex-1 overflow-y-auto">
      {collapsed ? (
        <div className="w-full max-w-[1400px] pl-3 pr-4 pb-4 pt-20 lg:pr-8 lg:pb-8">
          {children}
        </div>
      ) : (
        <div className="container mx-auto px-4 pb-4 pt-20 lg:px-8 lg:pb-8">{children}</div>
      )}
    </main>
  )
}
