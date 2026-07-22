'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home } from 'lucide-react'
import { NAV_LINKS } from '@/constants'

export default function DashboardHeader() {
  const pathname = usePathname()

  const currentPage = NAV_LINKS.find((link) =>
    link.href === '/dashboard'
      ? pathname === '/dashboard'
      : pathname.startsWith(link.href)
  )

  return (
    <header
      className="h-14 flex items-center justify-between px-6 border-b shrink-0"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)' }}
    >
      <div className="flex items-center gap-3">
        <span className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
          {currentPage?.label || 'Dashboard'}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="/"
          className="flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1.5 rounded-lg transition-colors hover:bg-[var(--teal-50)]"
          style={{ color: 'var(--teal-600)' }}
        >
          <Home size={14} />
          Home
        </Link>
      </div>
    </header>
  )
}
