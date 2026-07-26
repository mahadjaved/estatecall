'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home } from 'lucide-react'
import { NAV_LINKS } from '@/constants'
import { ModeToggle } from '@/components/mode-toggle'

export default function DashboardHeader() {
  const pathname = usePathname()

  const currentPage = NAV_LINKS.find((link) =>
    link.href === '/admin'
      ? pathname === '/admin'
      : pathname.startsWith(link.href)
  )

  return (
    <header className="h-16 flex items-center justify-between px-6 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 shrink-0">
      <div className="flex items-center gap-3">
        <h1 className="text-sm font-semibold text-foreground">
          {currentPage?.label || 'Dashboard'}
        </h1>
      </div>
      <div className="flex items-center gap-4">
        <Link
          href="/"
          className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md transition-colors hover:bg-accent hover:text-accent-foreground text-muted-foreground"
        >
          <Home size={14} />
          Back to site
        </Link>
        <div className="h-4 w-[1px] bg-border mx-1" />
        <ModeToggle />
      </div>
    </header>
  )
}
