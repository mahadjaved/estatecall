'use client'

/**
 * Settings → Team members.
 *
 * Wraps the already fully-wired `TeamMembersSection` (roster, roles,
 * removal, ownership transfer, invites — see
 * `src/components/settings/team-members.tsx`) so it also appears inside
 * the categorized Settings page. `/admin/team` keeps working as its own
 * route for direct navigation; both surfaces render the same component,
 * so there is exactly one implementation to maintain.
 */

import TeamMembersSection from '@/components/settings/team-members'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.members,
  key: 'team-roster',
  order: 1,
}

export default function TeamMembersSetting() {
  return <TeamMembersSection />
}
