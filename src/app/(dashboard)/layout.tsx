import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import DashboardSidebar from './sidebar'
import DashboardDock from './dock'
import DashboardHeader from './header'
import FloatingNotifications from './floating-notifications'
import DashboardMain from './main-container'
import { BusinessAccessProvider } from '@/hooks/use-business-access'
import { UnreadNotificationsProvider } from '@/hooks/use-unread-notifications'
import { getAccessibleBusiness } from '@/lib/business/access'
import { EMPTY_PERMISSIONS } from '@/lib/permissions'
import { AssistantWidget } from '@/components/assistant/assistant-widget'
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
  if (!user.email_confirmed_at) {
    redirect('/login?unverified=true')
  }

  const business = await getAccessibleBusiness(supabase, user, 'id, name, slug, brand_name')

  return (
    <BusinessAccessProvider key={user.id} initialAccess={{
      userId: user.id,
      businessId: business?.id ?? null,
      businessName: business?.name ?? null,
      brandName: business?.brand_name ?? null,
      isOwner: business?.isOwner ?? false,
      permissions: business?.permissions ?? EMPTY_PERMISSIONS,
    }}>
      <UnreadNotificationsProvider>
        <TooltipProvider>
          {/* Hosts the single AlertDialog that `useConfirm()` drives, replacing
              window.confirm across the dashboard. */}
          <ConfirmProvider>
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
          </ConfirmProvider>
        </TooltipProvider>
      </UnreadNotificationsProvider>
    </BusinessAccessProvider>
  )
}
