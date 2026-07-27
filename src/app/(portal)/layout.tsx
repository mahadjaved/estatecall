import Link from 'next/link'
import { APP_NAME } from '@/constants'

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen" style={{ background: 'var(--bg-page)' }}>
      <header className="border-b" style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-surface)' }}>
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link href="/" className="text-[15px] font-bold" style={{ color: 'var(--teal-700)' }}>
            {APP_NAME}
          </Link>
          <nav className="flex items-center gap-6">
            <Link href="/properties" className="text-[13px] font-medium hover:opacity-70" style={{ color: 'var(--text-2)' }}>
              Properties
            </Link>
            <Link href="/book" className="btn-primary text-[12px]">
              Book Appointment
            </Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
    </div>
  )
}
