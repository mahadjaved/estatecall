'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home } from 'lucide-react'
import { NAV_LINKS } from '@/constants'
import { ModeToggle } from '@/components/mode-toggle'
import { GlobalSearch } from '@/components/global-search'

export default function DashboardHeader() {
  const pathname = usePathname()

  const currentPage = NAV_LINKS.find((link) =>
    link.href === '/admin'
      ? pathname === '/admin'
      : pathname.startsWith(link.href)
  )

  return (
    <header className="h-16 flex items-center gap-4 px-6 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 shrink-0">
      <h1 className="text-sm font-semibold text-foreground shrink-0 hidden md:block">
        {currentPage?.label || 'Dashboard'}
      </h1>

      <div className="flex-1 flex justify-center px-2">
        {/* GlobalSearch reads search params, so it needs a Suspense boundary. */}
        <Suspense fallback={<div className="h-9 w-full max-w-md rounded-lg border bg-muted/40" />}>
          <GlobalSearch />
        </Suspense>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <Link
          href="/"
          className="hidden sm:flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md transition-colors hover:bg-accent hover:text-accent-foreground text-muted-foreground"
        >
          <Home size={14} />
          Back to site
        </Link>
        <div className="h-4 w-[1px] bg-border" />
        <ModeToggle />
      </div>
    </header>
  )
}
