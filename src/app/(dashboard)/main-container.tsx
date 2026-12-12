'use client'

import { usePathname } from 'next/navigation'
import { DashboardSkeleton } from '@/components/dashboard-skeleton'
import { useDashboardDestination } from '@/components/dashboard-navigation-progress'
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
      {changingPage && (
        <div className={pathname === '/admin/calendar' ? 'p-4' : 'contents'}>
          <DashboardSkeleton pathname={pathname} />
        </div>
      )}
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
  const fullBleed = FULL_BLEED_ROUTES.some((route) => pathname.startsWith(route))
  const useFloatingGutter = !dock && collapsed && !sticky

  return (
    <main
      data-dashboard-scroll
      className={cn(
        fullBleed ? 'flex-1 min-h-0 overflow-hidden flex flex-col' : 'flex-1 overflow-y-auto',
        fullBleed && 'pt-16',
        // Keep sticky calendar rows below the dashboard header and its search results.
        pathname === '/admin/calendar' && 'isolate',
        fullBleed && dock && 'pb-[5.25rem]'
      )}
    >
      <div className={cn(
        fullBleed ? 'contents' : 'pt-20',
        !fullBleed && (useFloatingGutter
          ? 'w-full max-w-[1400px] mx-auto pl-3 pr-4 lg:pr-8'
          : 'container mx-auto px-4 lg:px-8'),
        !fullBleed && (dock ? 'pb-24 lg:pb-28' : 'pb-4 lg:pb-8')
      )}>
        {content}
      </div>
    </main>
  )
}
