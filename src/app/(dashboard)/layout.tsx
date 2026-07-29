import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import DashboardSidebar from './sidebar'
import DashboardHeader from './header'
import FloatingNotifications from './floating-notifications'
import DashboardMain from './main-container'
import { DashboardAccessGate } from '@/components/dashboard-access-gate'
import { DashboardPreferencesSync } from '@/components/dashboard-preferences-sync'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()

  if (!supabase) {
    redirect('/login')
  }

  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <DashboardPreferencesSync />
      <DashboardSidebar user={user} />
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <DashboardHeader />
        <DashboardAccessGate>
          <DashboardMain>{children}</DashboardMain>
        </DashboardAccessGate>
      </div>
      <FloatingNotifications />
    </div>
  )
}
