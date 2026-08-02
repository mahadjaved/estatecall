import {
  FileText,
  FlaskConical,
  KeyRound,
  MessageCircle,
  Palette,
  Shield,
  Tags,
  User,
  Users,
  UsersRound,
} from 'lucide-react'
import type { SettingCategory } from './types'

/**
 * Category constants mirroring wacrm's `SECTION_META` — same ids, labels,
 * groups, and relative order as `/tmp/wacrm-reference`'s
 * `src/components/settings/settings-sections.ts`. wacrm's "API keys" and
 * "Templates" categories are declared here too (for wording/order parity)
 * even though — per the Step 2 audit — we don't populate a control under
 * "API keys" (no public API surface exists in this app; see
 * `docs/settings-registry-inventory.md`), so it simply never appears
 * (a category with zero registered settings renders nothing, by design).
 *
 * Quick replies live in the WhatsApp Web UI settings panel (not here).
 * Deals & currency was removed from Settings per product request.
 *
 * These are a *convenience*, not a requirement: any `*.setting.tsx` file
 * may declare its own inline category object instead of importing one of
 * these, and it will render exactly the same way. Re-using these constants
 * only keeps wording/icons/order consistent for the categories that map
 * 1:1 onto wacrm's.
 */
export const CATEGORY = {
  profile: { id: 'profile', label: 'Your profile', icon: User, group: 'account', order: 1 } as SettingCategory,
  security: { id: 'security', label: 'Login & security', icon: Shield, group: 'account', order: 2 } as SettingCategory,
  appearance: { id: 'appearance', label: 'Appearance', icon: Palette, group: 'account', order: 3 } as SettingCategory,

  whatsapp: { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, group: 'workspace', order: 1 } as SettingCategory,
  templates: { id: 'templates', label: 'Templates', icon: FileText, group: 'workspace', order: 2 } as SettingCategory,
  fields: { id: 'fields', label: 'Fields & tags', icon: Tags, group: 'workspace', order: 3 } as SettingCategory,
  members: { id: 'members', label: 'Team members', icon: UsersRound, group: 'workspace', order: 4 } as SettingCategory,
  accounts: { id: 'accounts', label: 'Created accounts', icon: Users, group: 'workspace', order: 5 } as SettingCategory,
  api: { id: 'api', label: 'API keys', icon: KeyRound, group: 'workspace', order: 6 } as SettingCategory,

  experimental: {
    id: 'experimental',
    label: 'Experimental',
    icon: FlaskConical,
    group: 'experimental',
    order: 1,
  } as SettingCategory,
} as const

/** Rail group display order + labels. `top` has no header, matching wacrm's
 *  unlabelled Overview slot. Any group id not listed here (a setting can
 *  declare an arbitrary `group` string) still renders — it gets its own
 *  section, titled with the raw id, appended after these. */
export const GROUP_ORDER: { id: string; label: string | null }[] = [
  { id: 'top', label: null },
  { id: 'account', label: 'Account' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'experimental', label: 'Experimental' },
]
