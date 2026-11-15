'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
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
    label: 'Leads',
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

const EXCLUDED_PREFIXES = ['/admin/whatsapp']

function getPageInfo(pathname: string): PageInfo {
  if (pathname === '/admin') return PAGE_INFO['/admin']
  const match = Object.keys(PAGE_INFO)
    .filter((href) => href !== '/admin')
    .sort((a, b) => b.length - a.length)
    .find((href) => pathname === href || pathname.startsWith(`${href}/`))
  return match ? PAGE_INFO[match] : PAGE_INFO['/admin']
}

export default function DashboardHeader() {
  const pathname = usePathname()
  const collapsed = useSidebarCollapsed()
  const sticky = useStickySidebar()
  const dock = useDockMode()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    function onScroll(event: Event) {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (!target.closest('main')) return
      setScrolled(target.scrollTop > 2)
    }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [])

  if (EXCLUDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null
  }

  const page = getPageInfo(pathname)
  const PageIcon = page.icon

  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-10">
      <GradualBlur
        position="top"
        target="page"
        height="5.5rem"
        strength={1.5}
        layers={3}
        curve="linear"
        exponential
        tint="transparent"
        autoHide={false}
        saturation={2.5}
        hoverIntensity={0.3}
        zIndex={10}
        style={{
          opacity: scrolled ? 1 : 0,
          transition: 'opacity 300ms ease',
        }}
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
          <NotificationsBell />
          <ModeToggle />
        </div>
      </div>
    </header>
  )
}
