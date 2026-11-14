'use client'

import { Suspense, useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { Globe, LogOut, Moon, Settings, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import Dock, { type DockItem, type DockMenuItem } from '@/components/dock/Dock'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import { useAccentTheme } from '@/hooks/use-accent-theme'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useDockMode } from '@/hooks/use-dock-mode'
import { useUnreadNotifications } from '@/hooks/use-unread-notifications'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { createClient } from '@/lib/supabase/client'
import { deriveAccentTokens, shouldUseMonochromeForHex } from '@/lib/themes'
import { cn } from '@/lib/utils'
import { getDashboardSections, isRouteActive, isSubRouteActive } from './navigation'

interface DashboardDockProps {
  user: SupabaseUser
}

export default function DashboardDock({ user }: DashboardDockProps) {
  const dockMode = useDockMode()
  if (!dockMode) return null
  return (
    <Suspense fallback={null}>
      <DashboardDockInner user={user} />
    </Suspense>
  )
}

function DashboardDockInner({ user }: DashboardDockProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { can } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const unreadCount = useUnreadNotifications()
  const { resolvedTheme, setTheme } = useTheme()
  const { accent, hex } = useAccentTheme()

  const isDark = resolvedTheme === 'dark'
  const isMono = accent.kind === 'monochrome' || shouldUseMonochromeForHex(hex)

  const handleSignOut = async () => {
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  const setThemeMode = (mode: 'light' | 'dark') => {
    setTheme(mode)
    saveDashboardPreference({ theme: mode })
  }

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>
  const email = user.email || ''
  const avatarUrl = (meta.avatar_url as string | undefined) || ''
  const initials = ((meta.full_name as string | undefined) || email || '?')
    .trim()
    .slice(0, 2)
    .toUpperCase()

  const { dockAccent, dockAccentInk, dockAccentMuted, dockBadge, monoDarkVars } = useMemo(() => {
    if (isMono) {
      return {
        dockAccent: isDark ? '#e4e4e7' : '#18181b',
        dockAccentInk: isDark ? '#18181b' : '#ffffff',
        dockAccentMuted: isDark ? 'rgba(24, 24, 27, 0.65)' : 'rgba(255, 255, 255, 0.72)',
        dockBadge: isDark ? '#3f3f46' : '#18181b',
        monoDarkVars: isDark
          ? ({
              '--dock-panel': 'rgba(24, 24, 27, 0.78)',
              '--dock-tile': 'linear-gradient(180deg, #27272a 0%, #18181b 100%)',
              '--dock-label': '#18181b',
              '--dock-menu': 'rgba(24, 24, 27, 0.88)',
            } as Record<string, string>)
          : undefined,
      }
    }

    const derived = deriveAccentTokens(hex)
    const modeTokens = isDark ? derived.dark : derived.light
    const lightInk = modeTokens.foreground === '0 0% 10%'
    return {
      dockAccent: `hsl(${modeTokens.primary})`,
      dockAccentInk: `hsl(${modeTokens.foreground})`,
      dockAccentMuted: lightInk ? 'rgba(24, 24, 27, 0.68)' : 'rgba(255, 255, 255, 0.72)',
      dockBadge: '#ff453a',
      monoDarkVars: undefined,
    }
  }, [hex, isDark, isMono])

  const sections = getDashboardSections(unreadCount)
    .map((section) => ({
      ...section,
      links: section.links
        .filter((link) => can(link.permission))
        .filter((link) => websiteEnabled || link.href !== '/admin/listings'),
    }))
    .filter((section) => section.links.length > 0)

  const items: DockItem[] = []

  sections.forEach((section, sectionIndex) => {
    if (sectionIndex > 0) {
      items.push({ separator: true })
    }
    section.links.forEach((link) => {
      const Icon = link.icon
      const active = isRouteActive(pathname, link.href)
      const menu: DockMenuItem[] | undefined = link.subLinks?.length
        ? link.subLinks.map((sub) => {
            const SubIcon = sub.icon
            return {
              label: sub.label,
              icon: SubIcon ? <SubIcon className="size-3.5" /> : undefined,
              checked: isSubRouteActive(pathname, searchParams, sub.href),
              onClick: () => router.push(sub.href),
            }
          })
        : undefined

      items.push({
        label: link.label,
        icon: <Icon className={cn('size-[1em]', active && 'text-primary')} />,
        active,
        badge: link.badge && link.badge > 0 ? (link.badge > 99 ? '99+' : link.badge) : undefined,
        onClick: () => router.push(link.href),
        menu,
      })
    })
  })

  if (items.length > 0) {
    items.push({ separator: true })
  }

  items.push({
    label: email ? `Account (${email})` : 'Account',
    icon: (
      <Avatar className="size-full rounded-none">
        {avatarUrl ? <AvatarImage src={avatarUrl} alt={email || 'User'} className="object-cover" /> : null}
        <AvatarFallback className="size-full rounded-none bg-transparent text-[0.72em] font-semibold text-current">
          {initials}
        </AvatarFallback>
      </Avatar>
    ),
    menu: [
      ...(email ? [{ label: email, disabled: true }, { separator: true as const }] : []),
      {
        label: 'Light mode',
        icon: <Sun className="size-3.5" />,
        checked: !isDark,
        onClick: () => setThemeMode('light'),
      },
      {
        label: 'Dark mode',
        icon: <Moon className="size-3.5" />,
        checked: isDark,
        onClick: () => setThemeMode('dark'),
      },
      { separator: true },
      {
        label: 'Settings',
        icon: <Settings className="size-3.5" />,
        onClick: () => router.push('/admin/settings'),
      },
      {
        label: 'Back to site',
        icon: <Globe className="size-3.5" />,
        onClick: () => router.push('/'),
      },
      { separator: true },
      {
        label: 'Log out',
        icon: <LogOut className="size-3.5" />,
        onClick: handleSignOut,
      },
    ],
  })

  return (
    <Dock
      items={items}
      position="bottom"
      theme={isDark ? 'dark' : 'light'}
      baseItemSize={44}
      magnification={62}
      panelHeight={60}
      gap={7}
      distance={160}
      roundness={0.52}
      accentColor={dockAccent}
      badgeColor={dockBadge}
      style={
        {
          zIndex: 30,
          '--dock-accent-ink': dockAccentInk,
          '--dock-accent-muted': dockAccentMuted,
          ...monoDarkVars,
        } as React.CSSProperties
      }
    />
  )
}
