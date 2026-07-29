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
import { cn } from '@/lib/utils'

interface PageInfo {
  label: string
  description: string
  icon: LucideIcon
}

/**
 * Per-route identity for the floating page pill. Labels mirror what the old
 * top bar showed (via NAV_LINKS); descriptions mirror each page's own
 * subtitle so the hover "About" never promises more than the page delivers.
 */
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

/**
 * The WhatsApp inbox is a full-app surface with its own chrome — the floating
 * header is not implemented there at all (by design).
 */
const EXCLUDED_PREFIXES = ['/admin/whatsapp']

function getPageInfo(pathname: string): PageInfo {
  if (pathname === '/admin') return PAGE_INFO['/admin']
  const match = Object.keys(PAGE_INFO)
    .filter((href) => href !== '/admin')
    .sort((a, b) => b.length - a.length)
    .find((href) => pathname === href || pathname.startsWith(`${href}/`))
  // Preserve the old top bar's fallback for unmapped routes.
  return match ? PAGE_INFO[match] : PAGE_INFO['/admin']
}

export default function DashboardHeader() {
  const pathname = usePathname()
  const [scrolled, setScrolled] = useState(false)

  // The page scrolls inside <main> (or inner panes on full-bleed pages), so
  // listen in the capture phase for scroll events from any element in <main>.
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
      {/* Scroll backdrop: a progressive wash starting at the very top edge and
          fading out across the whole top bar (fixed inset-x-0 top-0 h-24).
          Renders at z-10 behind both the floating sidebar (z-20) and top elements (z-20).
          The colour comes from `.scroll-fade-top` so it tracks the admin's
          accent in light mode and fades from pure black in dark mode. */}
      <div
        aria-hidden
        className={cn(
          'fixed inset-x-0 top-0 h-24 pointer-events-none z-10 scroll-fade-top transition-opacity duration-300',
          scrolled ? 'opacity-100' : 'opacity-0'
        )}
      />

      <div className="relative z-20 flex items-start gap-3 px-4 pt-3 lg:px-8">
        {/* Page pill — expands on hover/focus to reveal the page's About
            blurb. Fixed width so the search field never shifts around it. */}
        <div className="group pointer-events-auto relative z-10 hidden w-44 shrink-0 md:block" tabIndex={0}>
          <div className="overflow-hidden rounded-xl border bg-background shadow-soft transition-shadow duration-200 group-hover:shadow-card">
            <div className="flex h-9 items-center gap-2 px-3">
              <PageIcon className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate text-sm font-semibold text-foreground">{page.label}</span>
            </div>
            <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-300 ease-out group-hover:grid-rows-[1fr] group-focus-within:grid-rows-[1fr]">
              <div className="min-h-0 overflow-hidden">
                <p className="px-3 pb-2.5 pt-0.5 text-xs leading-relaxed text-muted-foreground opacity-0 transition-opacity delay-100 duration-200 group-hover:opacity-100 group-focus-within:opacity-100">
                  {page.description}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex min-w-0 flex-1 justify-center px-2">
          {/* GlobalSearch reads search params, so it needs a Suspense boundary. */}
          <Suspense fallback={<div className="h-9 w-full max-w-md rounded-xl border bg-background shadow-soft" />}>
            <GlobalSearch />
          </Suspense>
        </div>

        <div className="pointer-events-auto relative z-10 flex shrink-0 items-start gap-2">
          <Link
            href="/"
            className="hidden h-9 items-center gap-1.5 rounded-xl border bg-background px-3 text-xs font-medium text-muted-foreground shadow-soft transition-colors hover:bg-accent hover:text-accent-foreground sm:flex"
          >
            <Home size={14} />
            Back to site
          </Link>
          <ModeToggle />
        </div>
      </div>
    </header>
  )
}
