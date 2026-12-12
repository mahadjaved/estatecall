'use client'

import { usePathname } from 'next/navigation'
import { DashboardSkeleton } from '@/components/dashboard-skeleton'
import { useDashboardDestination } from '@/components/dashboard-navigation-progress'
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
  const committedPathname = usePathname()
  const destination = useDashboardDestination()
  const pathname = destination?.pathname ?? committedPathname
  const changingPage = pathname !== committedPathname
  const content = (
    <>
      <div className={changingPage ? 'hidden' : 'contents'}>{children}</div>
      {changingPage && <DashboardSkeleton pathname={pathname} />}
      {destination && !changingPage && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden">
          <span className="sr-only">Loading page…</span>
          <div aria-hidden="true" className="h-full bg-primary/70 motion-safe:animate-pulse" />
        </div>
      )}
    </>
  )
  const collapsed = useSidebarCollapsed()
  const sticky = useStickySidebar()
  const dock = useDockMode()
  const navButton = useIsMobile() && !dock
  const assistant = useAssistantAccess()
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))
  const headerless = NO_HEADER_ROUTES.some((route) => pathname.startsWith(route))
  const useFloatingGutter = !dock && collapsed && !sticky

  const orbClearance =
    assistant.available && reservesOrbClearance(pathname)
      ? ORB_CLEARANCE_PADDING[getAssistantAnchor({ dock, navButton })]
      : null

  return (
    <main
      data-dashboard-scroll
      className={cn(
        fullBleed ? 'flex-1 min-h-0 overflow-hidden flex flex-col' : 'flex-1 overflow-y-auto',
        fullBleed && !headerless && 'pt-16',
        fullBleed && dock && 'pb-[5.25rem]'
      )}
    >
      <div className={cn(
        fullBleed ? 'contents' : 'pt-20',
        !fullBleed && (useFloatingGutter
          ? 'w-full max-w-[1400px] mx-auto pl-3 pr-4 lg:pr-8'
          : 'container mx-auto px-4 lg:px-8'),
        !fullBleed && (orbClearance ?? (dock ? 'pb-24 lg:pb-28' : 'pb-4 lg:pb-8'))
      )}>
        {content}
      </div>
    </main>
  )
}
