'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useDashboardDestination } from '@/components/dashboard-navigation-progress'
import {
  Bot,
  Bell,
  Building2,
  Calendar,
  Code,
  Eye,
  Globe,
  Home,
  LayoutDashboard,
  MessageSquare,
  ScrollText,
  Settings,
  Users,
  UsersRound,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import { AssistantWidget } from '@/components/assistant/assistant-widget'
import { ModeToggle } from '@/components/mode-toggle'
import { GlobalSearch } from '@/components/global-search'
import { NotificationsBell } from '@/components/notifications-bell'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useDockMode } from '@/hooks/use-dock-mode'
import { useSidebarCollapsed } from '@/hooks/use-sidebar-collapsed'
import { useStickySidebar } from '@/hooks/use-sticky-sidebar'
import GradualBlur from '@/components/ui/gradual-blur'

interface PageInfo {
  label: string
  description: string
  icon: LucideIcon
}

const PAGE_INFO: Record<string, PageInfo> = {
  '/admin': {
    label: 'Dashboard',
    description: 'Your business at a glance — KPIs, activity, and what is happening today.',
    icon: LayoutDashboard,
  },
  '/admin/listings': {
    label: 'Listings',
    description: 'Manage and showcase your property portfolio.',
    icon: Building2,
  },
  '/admin/appointments': {
    label: 'Appointments',
    description: 'Manage your scheduled appointments.',
    icon: Eye,
  },
  '/admin/calendar': {
    label: 'Calendar',
    description: 'Coordinate viewings and appointments.',
    icon: Calendar,
  },
  '/admin/leads': {
    label: 'Clients',
    description: 'Monitor and organize your database of potential clients.',
    icon: Users,
  },
  '/admin/logs': {
    label: 'Logs',
    description: 'History of all AI-driven customer conversations.',
    icon: ScrollText,
  },
  '/admin/agents': {
    label: 'Agents',
    description: 'Configure, train, and monitor your AI calling agents.',
    icon: Bot,
  },
  '/admin/flows': {
    label: 'Flows',
    description: 'Automate WhatsApp conversations — greet, qualify, tag, and hand off.',
    icon: Workflow,
  },
  '/admin/widget': {
    label: 'Widget',
    description: 'Get the code to embed the AI chatbot on your website.',
    icon: Code,
  },
  '/admin/website': {
    label: 'Website',
    description: 'Build and customize your public website.',
    icon: Globe,
  },
  '/admin/whatsapp': {
    label: 'WhatsApp',
    description: 'Manage your WhatsApp conversations.',
    icon: MessageSquare,
  },
  '/admin/tickets': {
    label: 'Tickets',
    description: 'Manage support conversations.',
    icon: MessageSquare,
  },
  '/admin/notifications': {
    label: 'Notifications',
    description: 'Stay updated on tickets, appointments, and WhatsApp messages.',
    icon: Bell,
  },
  '/admin/team': {
    label: 'Team',
    description: 'Invite teammates, set what each of them can do, and hand over ownership.',
    icon: UsersRound,
  },
  '/admin/settings': {
    label: 'Settings',
    description: 'Everything in one place — your account and your workspace.',
    icon: Settings,
  },
}

/**
 * The dashboard's scroll container — see scrollport in
 * `src/app/(dashboard)/main-container.tsx`. Selected by attribute rather than
 * by tag so the blur keeps tracking the right element if the markup changes.
 */
const MAIN_SCROLLER = '[data-dashboard-scroll]'

function getPageInfo(pathname: string): PageInfo {
  if (pathname === '/admin') return PAGE_INFO['/admin']
  const match = Object.keys(PAGE_INFO)
    .filter((href) => href !== '/admin')
    .sort((a, b) => b.length - a.length)
    .find((href) => pathname === href || pathname.startsWith(`${href}/`))
  return match ? PAGE_INFO[match] : PAGE_INFO['/admin']
}

export default function DashboardHeader() {
  const committedPathname = usePathname()
  const destination = useDashboardDestination()
  const pathname = destination?.pathname ?? committedPathname
  const collapsed = useSidebarCollapsed()
  const sticky = useStickySidebar()
  const dock = useDockMode()

  const page = getPageInfo(pathname)
  const PageIcon = page.icon

  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-10">
      {/* Progressive top blur. The reveal is driven by scroll position, so the
          blur grows out of the page over the first few dozen pixels and
          recedes the same way — no visible threshold, no pop.
          No tint wash: any coloured wash over the blurred band is visible as a
          haze in light mode (the top bar looked dirty-tinted rather than
          blurred). The blur is the effect; nothing is painted on top of it. */}
      <GradualBlur
        position="top"
        target="page"
        height="var(--scroll-blur-reach)"
        width="100%"
        // The original blur geometry from before this round of changes: 1.5
        // strength over 3 linear layers. Later revisions quietly thickened it
        // to 1.6 / 5 / ease-out, which is why the edge stopped looking like the
        // blur it used to be. Nothing here paints colour: saturation is left at
        // its neutral default and the tint is explicitly transparent.
        strength={1.5}
        layers={3}
        curve="linear"
        exponential
        tint="transparent"
        scrollReveal
        // The dashboard scrolls an inner <main>, not the window, so the
        // reveal has to watch that element. `target="page"` alone would read
        // window.scrollY, which never moves here and would pin the blur off.
        container={MAIN_SCROLLER}
        revealDistance={56}
        revealDuration={380}
        // Moving the pointer into the blurred edge eases it off so whatever is
        // under the pointer sharpens up; leaving restores it. 0.3 is the
        // original value — it is a gentle dip, so the edge never appears to
        // flicker or vanish as the pointer crosses it.
        hoverIntensity={0.3}
        zIndex={10}
      />

      <div
        className={cn(
          'relative z-20 flex items-start gap-3 pt-3',
          !dock && !sticky && collapsed ? 'pl-3 pr-4 lg:pr-8' : 'px-4 lg:px-8'
        )}
      >
        {/* Floating page pill — stays a crisp pill while showing the page description in a detached popover on hover/focus */}
        <div className="pointer-events-none relative z-10 hidden w-44 shrink-0 items-center md:flex">
          <div
            tabIndex={0}
            aria-describedby="dashboard-page-description"
            className="glass-pill group pointer-events-auto relative inline-flex h-9 max-w-full items-center gap-2 rounded-full border px-3.5 outline-none transition-colors"
          >
            <PageIcon className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate text-sm font-semibold text-foreground">{page.label}</span>

            <div
              id="dashboard-page-description"
              role="tooltip"
              className="popover-surface pointer-events-none invisible absolute left-0 top-full z-30 mt-2 w-64 origin-top-left translate-y-1 p-3 opacity-0 transition-all duration-150 ease-out group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:visible group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
            >
              <div className="flex items-center gap-1.5">
                <PageIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="text-xs font-semibold text-foreground">{page.label}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {page.description}
              </p>
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex min-w-0 flex-1 justify-center px-2">
          {/* Width matches GlobalSearch's trigger so the bar does not resize
              when it hydrates. */}
          <Suspense fallback={<div className="glass-pill h-10 w-full max-w-[500px] rounded-full" />}>
            <GlobalSearch />
          </Suspense>
        </div>

        <div className="pointer-events-auto relative z-10 flex shrink-0 items-start gap-2">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="glass-pill hidden h-9 rounded-full gap-1.5 text-xs sm:flex"
                >
                  <Link href="/">
                    <Home size={14} />
                    Back to site
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Return to public site</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <AssistantWidget />
          <NotificationsBell />
          <ModeToggle />
        </div>
      </div>
    </header>
  )
}
