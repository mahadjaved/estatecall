import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import DashboardSidebar from './sidebar'
import DashboardDock from './dock'
import DashboardHeader from './header'
import FloatingNotifications from './floating-notifications'
import DashboardMain from './main-container'
import { DashboardNavigationProgress } from '@/components/dashboard-navigation-progress'
import { AssistantWidget } from '@/components/assistant/assistant-widget'
import { DashboardAccessGate } from '@/components/dashboard-access-gate'
import { DashboardPreferencesSync } from '@/components/dashboard-preferences-sync'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmProvider } from '@/components/ui/confirm-dialog'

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
    <TooltipProvider>
      {/* Hosts the single AlertDialog that `useConfirm()` drives, replacing
          window.confirm across the dashboard. */}
      <ConfirmProvider>
        <DashboardNavigationProgress>
          <div className="flex h-screen overflow-hidden bg-background">
            <DashboardPreferencesSync />
            <DashboardSidebar user={user} />
            {/* The header is a floating overlay (it renders its pills absolutely
                positioned above the content), so <main> fills the whole column and
                scrolls beneath it. */}
            <div className="relative flex-1 flex flex-col overflow-hidden min-w-0">
              <DashboardMain>{children}</DashboardMain>
              <DashboardHeader />
              <DashboardDock user={user} />
            </div>
            <FloatingNotifications />
            {/* The in-app assistant: an orb in the bottom-right corner and the
                panel it opens. It decides for itself whether to render. */}
            <AssistantWidget />
          </div>
        </DashboardNavigationProgress>
          <FloatingNotifications />
        </div>
      </ConfirmProvider>
    </TooltipProvider>
  )
}
