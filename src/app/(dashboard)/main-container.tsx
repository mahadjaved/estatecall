'use client'

import { usePathname } from 'next/navigation'
import { useSidebarCollapsed } from '@/hooks/use-sidebar-collapsed'
import { useStickySidebar } from '@/hooks/use-sticky-sidebar'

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
  const sticky = useStickySidebar()
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))
  const headerless = NO_HEADER_ROUTES.some((route) => pathname.startsWith(route))

  if (fullBleed) {
    return (
      <main className={`flex-1 min-h-0 overflow-hidden flex flex-col${headerless ? '' : ' pt-16'}`}>
        {children}
      </main>
    )
  }

  // When the sidebar is collapsed into a narrow rail, the page content keeps a
  // 12px left gutter so it lines up with the sidebar's own 12px margins
  // (top / left / bottom). `mx-auto` only has an effect once the viewport is
  // wider than the 1400px cap — below that the container is already full width,
  // so the 12px alignment is untouched. Above it (a wide monitor, or a zoomed-
  // out browser) the block centres instead of hugging the left edge and leaving
  // dead space on the right.
  //
  // The floating header pills are positioned separately and full-bleed, so the
  // page-name pill stays pinned to the left regardless of this.
  //
  // The floating header pills occupy the top ~3rem (pt-3 + h-9); pt-16 keeps
  // content clear of them while it scrolls underneath.
  // In sticky mode the sidebar is flush (no outer margin), so the
  // 12px left gutter used for the floating panel is not needed.
  const useFloatingGutter = collapsed && !sticky

  return (
    <main className="flex-1 overflow-y-auto">
      {useFloatingGutter ? (
        <div className="w-full max-w-[1400px] mx-auto pl-3 pr-4 pb-4 pt-20 lg:pr-8 lg:pb-8">
          {children}
        </div>
      ) : (
        <div className="container mx-auto px-4 pb-4 pt-20 lg:px-8 lg:pb-8">{children}</div>
      )}
    </main>
  )
}
