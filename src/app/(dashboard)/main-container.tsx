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

// These pages handle their own viewport layout inside the dashboard shell.
const FULL_BLEED_ROUTES = ['/admin/whatsapp', '/admin/website', '/admin/calendar']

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
  const calendar = pathname === '/admin/calendar'
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))

  if (fullBleed) {
    return (
      <main
        data-dashboard-scroll
        className={cn(
          'flex-1 min-h-0 overflow-hidden flex flex-col pt-16',
          // Keep sticky calendar rows below the dashboard header and its search results.
          calendar && 'isolate',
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

  return (
    // `data-dashboard-scroll` is the hook the header's progressive blur watches
    // for its reveal — it is the element that actually scrolls.
    <main data-dashboard-scroll className="flex-1 overflow-y-auto">
      {useFloatingGutter ? (
        <div
          className="mx-auto w-full max-w-[1400px] pb-4 pl-3 pr-4 pt-20 lg:pb-8 lg:pr-8"
        >
          {children}
        </div>
      ) : (
        <div
          className={cn(
            'container mx-auto px-4 pt-20 lg:px-8',
            dock ? 'pb-24 lg:pb-28' : 'pb-4 lg:pb-8'
          )}
        >
          {children}
        </div>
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
