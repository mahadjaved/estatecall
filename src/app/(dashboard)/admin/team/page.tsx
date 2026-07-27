'use client'

/**
 * Team management page.
 *
 * Mirrors wacrm's Settings → Members tab, but promoted to its own route
 * so team management is reachable from the nav rather than only by
 * scrolling the Settings page. The Settings page keeps its embedded
 * copy of the same component, so both surfaces stay in step.
 */

import { Users } from 'lucide-react'
import TeamMembersSection from '@/components/settings/team-members'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { useState } from 'react'

export default function TeamPage() {
  const [inviteRequested, setInviteRequested] = useState(0)

  // `?action=invite` — global search routes "Invite a teammate" here.
  useDeepLinkAction({ invite: () => setInviteRequested((n) => n + 1) })

  return (
    <div className="animate-in space-y-6 pb-20 duration-500 fade-in">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
          <Users className="h-5 w-5 text-primary" />
        </span>
        <div>
          <h1 className="text-2xl font-bold">Team</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Invite teammates, set what each of them can do, and hand over ownership.
          </p>
        </div>
      </div>

      <TeamMembersSection openInvite={inviteRequested > 0} key={`team-${inviteRequested}`} />
    </div>
  )
}
