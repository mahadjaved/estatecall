'use client'

import { usePathname } from 'next/navigation'
import {
  getAssistantAnchor,
  reservesOrbClearance,
  type AssistantAnchor,
} from '@/components/assistant/placement'
import { useIsMobile } from '@/components/ui/sidebar'
import { useAssistantAccess } from '@/hooks/use-assistant-access'
import { useDockMode } from '@/hooks/use-dock-mode'
import { useSidebarCollapsed } from '@/hooks/use-sidebar-collapsed'
import { useStickySidebar } from '@/hooks/use-sticky-sidebar'
import { cn } from '@/lib/utils'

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

/**
 * Bottom padding that lets the last row of a scrolling page clear the
 * assistant's orb: the orb's distance from the edge (`ANCHOR_BOTTOM_REM`), its
 * own 3.5rem, and 0.5rem of air. It does not count on a page having bottom
 * padding of its own, because not every page does.
 */
const ORB_CLEARANCE_PADDING: Record<AssistantAnchor, string> = {
  corner: 'pb-[5.5rem]',
  'above-nav-button': 'pb-[9.25rem]',
  'above-dock': 'pb-[9.5rem]',
}

export default function DashboardMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const collapsed = useSidebarCollapsed()
  const sticky = useStickySidebar()
  const dock = useDockMode()
  const navButton = useIsMobile() && !dock
  const assistant = useAssistantAccess()
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))
  const headerless = NO_HEADER_ROUTES.some((route) => pathname.startsWith(route))

  if (fullBleed) {
    return (
      <main
        data-dashboard-scroll
        className={cn(
          'flex-1 min-h-0 overflow-hidden flex flex-col',
          !headerless && 'pt-16',
          dock && 'pb-[5.25rem]'
        )}
      >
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
  // The floating header pills occupy the top ~3rem (pt-3 + h-9); pt-20 keeps
  // content clear of them while it scrolls underneath.
  // In sticky mode the sidebar is flush (no outer margin), so the
  // 12px left gutter used for the floating panel is not needed.
  // In bottom dock mode the sidebar is disabled, so the gutter is symmetric
  // and generous bottom padding keeps scrolled content clear of the dock.
  const useFloatingGutter = !dock && collapsed && !sticky

  // The assistant's orb floats over the bottom-right corner, which is where
  // every table keeps its Previous / Next buttons. Scrolling pages leave room
  // below their content so the last row can be scrolled clear of it. Pages
  // sized to the viewport opt out and the orb moves instead (see placement.ts).
  // Without the orb (the assistant is off for this person, or access is still
  // loading) the classes below are exactly what they were before it existed.
  const orbClearance =
    assistant.available && reservesOrbClearance(pathname)
      ? ORB_CLEARANCE_PADDING[dock ? 'above-dock' : getAssistantAnchor({ dock, navButton })]
      : null

  return (
    // `data-dashboard-scroll` is the hook the header's progressive blur watches
    // for its reveal — it is the element that actually scrolls.
    <main data-dashboard-scroll className="flex-1 overflow-y-auto">
      {useFloatingGutter ? (
        <div
          className={cn(
            'w-full max-w-[1400px] mx-auto pl-3 pr-4',
            orbClearance ?? 'pb-4',
            'pt-20 lg:pr-8',
            !orbClearance && 'lg:pb-8'
          )}
        >
          {children}
        </div>
      ) : (
        <div
          className={cn(
            'container mx-auto px-4 pt-20 lg:px-8',
            orbClearance ?? (dock ? 'pb-24 lg:pb-28' : 'pb-4 lg:pb-8')
          )}
        >
          {children}
        </div>
      )}
    </main>
  )
}
