import {
  Bot,
  Building2,
  Calendar,
  Bell,
  Code,
  Eye,
  Globe,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  MessageCircle,
  MessageSquare,
  Plus,
  ScrollText,
  Settings,
  Sparkles,
  Users,
  UsersRound,
  UserPlus,
  BookOpen,
  BarChart3,
  Send,
  Palette,
  Workflow,
  Tags,
  User,
  Shield,
  Zap,
  Ticket,
  type LucideIcon,
} from 'lucide-react'

/**
 * Global search registry.
 *
 * Two kinds of entries live here:
 *   - `page`   — plain navigation to a route (or a route + tab, which is how
 *                we reach a sub-page inside a sub-page).
 *   - `action` — navigation that additionally *performs* something on arrival,
 *                e.g. opening the "create listing" modal.
 *
 * Actions are expressed as URL search params rather than global state so they
 * survive a full page load, can be linked/bookmarked, and don't require a
 * cross-page store. Each destination page reads the param via
 * `useDeepLinkAction` and clears it once handled.
 */

export type CommandKind = 'page' | 'action'

export interface CommandItem {
  id: string
  /** Primary label shown in the palette. */
  label: string
  /** Secondary line — explains what will happen. */
  description?: string
  /** Breadcrumb-ish grouping, e.g. "Schedule" or "AI Agent". */
  group: string
  icon: LucideIcon
  kind: CommandKind
  /** Destination, including any `?action=` / `?tab=` deep-link params. */
  href: string
  /** Extra search terms that should match this entry. */
  keywords?: string[]
}

/** Query-param name used for "do something on arrival" deep links. */
export const ACTION_PARAM = 'action'
/** Query-param name used to select a tab / sub-page on arrival. */
export const TAB_PARAM = 'tab'

export const COMMANDS: CommandItem[] = [
  // ---------------------------------------------------------------- Pages
  { id: 'overview', label: 'Overview', description: 'Dashboard home and KPIs', group: 'Navigation', icon: LayoutDashboard, kind: 'page', href: '/admin', keywords: ['dashboard', 'home', 'stats', 'kpi'] },
  { id: 'listings', label: 'Listings', description: 'All properties', group: 'Navigation', icon: Building2, kind: 'page', href: '/admin/listings', keywords: ['property', 'properties', 'homes', 'real estate'] },
  { id: 'viewings', label: 'Viewings', description: 'Appointment records', group: 'Navigation', icon: Eye, kind: 'page', href: '/admin/appointments', keywords: ['appointments', 'tours', 'visits'] },
  { id: 'schedule', label: 'Schedule', description: 'Calendar of viewings', group: 'Navigation', icon: Calendar, kind: 'page', href: '/admin/calendar', keywords: ['calendar', 'agenda', 'upcoming'] },
  { id: 'clients', label: 'Clients', description: 'Leads and contacts', group: 'Navigation', icon: Users, kind: 'page', href: '/admin/leads', keywords: ['leads', 'contacts', 'crm', 'buyers'] },
  { id: 'logs', label: 'Logs', description: 'Chat transcripts and activity', group: 'Navigation', icon: ScrollText, kind: 'page', href: '/admin/logs', keywords: ['history', 'transcripts', 'audit'] },
  { id: 'whatsapp', label: 'WhatsApp', description: 'Shared WhatsApp inbox', group: 'Navigation', icon: MessageCircle, kind: 'page', href: '/admin/whatsapp', keywords: ['inbox', 'chat', 'messages', 'wa'] },
  { id: 'flows', label: 'Flows', description: 'Automated WhatsApp conversation flows', group: 'Navigation', icon: Workflow, kind: 'page', href: '/admin/flows', keywords: ['automation', 'automations', 'chatbot', 'builder', 'triggers'] },
  { id: 'widget', label: 'Widget', description: 'Website chat widget embed', group: 'Navigation', icon: Code, kind: 'page', href: '/admin/widget', keywords: ['embed', 'snippet', 'script'] },
  { id: 'website', label: 'Website', description: 'Public site builder', group: 'Navigation', icon: Globe, kind: 'page', href: '/admin/website', keywords: ['site', 'landing', 'pages', 'branding'] },
  { id: 'tickets', label: 'Tickets', description: 'Client support requests', group: 'Navigation', icon: MessageSquare, kind: 'page', href: '/admin/tickets', keywords: ['support', 'help', 'requests'] },
  { id: 'sales-agents', label: 'Sales Agents', description: 'Agent performance, routing and invitations', group: 'Navigation', icon: UsersRound, kind: 'page', href: '/admin/sales-agents', keywords: ['members', 'invite', 'permissions', 'staff', 'performance', 'routing'] },
  { id: 'notifications', label: 'Notifications', description: 'Alerts and updates', group: 'Navigation', icon: Bell, kind: 'page', href: '/admin/notifications', keywords: ['alerts', 'unread'] },
  { id: 'settings', label: 'Settings', description: 'Organization and account', group: 'Navigation', icon: Settings, kind: 'page', href: '/admin/settings', keywords: ['preferences', 'config'] },
  { id: 'ai-agent', label: 'AI Agent', description: 'Configure the assistant', group: 'Navigation', icon: Bot, kind: 'page', href: '/admin/agents', keywords: ['ai', 'assistant', 'bot'] },

  // ------------------------------------------------- Sub-pages (tabs)
  { id: 'ai-setup', label: 'AI Agent → Setup', description: 'Model, provider, and API key', group: 'AI Agent', icon: Bot, kind: 'page', href: `/admin/agents?${TAB_PARAM}=setup`, keywords: ['model', 'api key', 'provider', 'gemini', 'openai'] },
  { id: 'ai-playground', label: 'AI Agent → Playground', description: 'Test the assistant live', group: 'AI Agent', icon: Sparkles, kind: 'page', href: `/admin/agents?${TAB_PARAM}=playground`, keywords: ['test', 'try', 'chat', 'sandbox'] },
  { id: 'ai-knowledge', label: 'AI Agent → Knowledge', description: 'Documents the AI can answer from', group: 'AI Agent', icon: BookOpen, kind: 'page', href: `/admin/agents?${TAB_PARAM}=knowledge`, keywords: ['documents', 'training', 'faq', 'rag'] },
  { id: 'ai-usage', label: 'AI Agent → Usage', description: 'Token spend and request volume', group: 'AI Agent', icon: BarChart3, kind: 'page', href: `/admin/agents?${TAB_PARAM}=usage`, keywords: ['tokens', 'cost', 'billing', 'quota'] },
  { id: 'ai-saved', label: 'AI Agent → Saved Agents', description: 'Manage saved agent presets', group: 'AI Agent', icon: Bot, kind: 'page', href: `/admin/agents?${TAB_PARAM}=agents`, keywords: ['presets', 'personas'] },

  { id: 'widget-html', label: 'Widget → HTML embed code', description: 'Copy the plain HTML snippet', group: 'Widget', icon: Code, kind: 'page', href: `/admin/widget?${TAB_PARAM}=html`, keywords: ['script', 'snippet', 'install'] },
  { id: 'widget-react', label: 'Widget → React embed code', description: 'Copy the React snippet', group: 'Widget', icon: Code, kind: 'page', href: `/admin/widget?${TAB_PARAM}=react` },
  { id: 'widget-nextjs', label: 'Widget → Next.js embed code', description: 'Copy the Next.js snippet', group: 'Widget', icon: Code, kind: 'page', href: `/admin/widget?${TAB_PARAM}=nextjs` },
  { id: 'widget-vue', label: 'Widget → Vue embed code', description: 'Copy the Vue snippet', group: 'Widget', icon: Code, kind: 'page', href: `/admin/widget?${TAB_PARAM}=vue` },

  // ---------------------------------------------- Settings sub-pages
  { id: 'settings-overview', label: 'Settings → Overview', description: 'All settings at a glance', group: 'Settings', icon: Settings, kind: 'page', href: `/admin/settings?${TAB_PARAM}=overview`, keywords: ['preferences'] },
  { id: 'settings-profile', label: 'Settings → Your profile', description: 'Name, email, and avatar', group: 'Settings', icon: User, kind: 'page', href: `/admin/settings?${TAB_PARAM}=profile`, keywords: ['account', 'me', 'name'] },
  { id: 'settings-security', label: 'Settings → Login & security', description: 'Password and session security', group: 'Settings', icon: Shield, kind: 'page', href: `/admin/settings?${TAB_PARAM}=security`, keywords: ['password', 'credentials', '2fa'] },
  { id: 'settings-appearance', label: 'Settings → Appearance', description: 'Theme mode and accent color / branding', group: 'Settings', icon: Palette, kind: 'page', href: `/admin/settings?${TAB_PARAM}=appearance`, keywords: ['branding', 'theme', 'color', 'dark mode', 'accent', 'look and feel'] },
  { id: 'settings-business', label: 'Settings → Business profile', description: 'Agency name, phone, address, branding', group: 'Settings', icon: Building2, kind: 'page', href: `/admin/settings?${TAB_PARAM}=business-profile`, keywords: ['branding', 'company', 'agency', 'logo', 'business name'] },
  { id: 'settings-whatsapp', label: 'Settings → WhatsApp', description: 'Workspace WhatsApp connection summary', group: 'Settings', icon: MessageCircle, kind: 'page', href: `/admin/settings?${TAB_PARAM}=whatsapp`, keywords: ['meta', 'cloud api'] },
  { id: 'settings-fields', label: 'Settings → Fields & tags', description: 'Custom CRM fields and contact tags', group: 'Settings', icon: Tags, kind: 'page', href: `/admin/settings?${TAB_PARAM}=fields`, keywords: ['custom fields', 'tags', 'crm fields'] },
  { id: 'settings-accounts', label: 'Settings → Created accounts', description: 'All created accounts (verified & unverified) and deletion', group: 'Settings', icon: Users, kind: 'page', href: `/admin/settings?${TAB_PARAM}=accounts`, keywords: ['accounts', 'users', 'created accounts', 'unverified', 'verified', 'delete account'] },
  { id: 'settings-website-knowledge', label: 'Settings → Website Knowledge', description: 'Import content from your website into the AI Knowledge Base', group: 'Settings', icon: Globe, kind: 'page', href: `/admin/settings?${TAB_PARAM}=website-knowledge`, keywords: ['website import', 'crawl', 'scrape', 'website content', 'auto import', 'knowledge base'] },

  // ----------------------------------------------------------- Actions
  {
    id: 'new-listing',
    label: 'Create new listing',
    description: 'Opens the new property form',
    group: 'Actions',
    icon: Plus,
    kind: 'action',
    href: `/admin/listings?${ACTION_PARAM}=new`,
    keywords: ['add property', 'new property', 'add listing', 'create property'],
  },
  {
    id: 'new-flow',
    label: 'Create new flow',
    description: 'Starts a blank WhatsApp automation flow',
    group: 'Actions',
    icon: Workflow,
    kind: 'action',
    href: `/admin/flows?${ACTION_PARAM}=new`,
    keywords: ['new automation', 'add flow', 'create automation', 'chatbot builder'],
  },
  {
    id: 'book-viewing',
    label: 'Book a viewing',
    description: 'Opens the new appointment form',
    group: 'Actions',
    icon: Calendar,
    kind: 'action',
    href: `/admin/calendar?${ACTION_PARAM}=new`,
    keywords: ['new appointment', 'schedule viewing', 'add appointment', 'book tour'],
  },
  {
    id: 'new-appointment-list',
    label: 'New appointment (Viewings)',
    description: 'Create an appointment from the Viewings page',
    group: 'Actions',
    icon: Eye,
    kind: 'action',
    href: `/admin/appointments`,
    keywords: ['viewing', 'tour'],
  },
  {
    id: 'new-whatsapp-message',
    label: 'Send a WhatsApp message',
    description: 'Opens the new conversation composer',
    group: 'Actions',
    icon: Send,
    kind: 'action',
    href: `/admin/whatsapp?${ACTION_PARAM}=compose`,
    keywords: ['new chat', 'message contact', 'compose', 'text someone'],
  },
  {
    id: 'whatsapp-settings',
    label: 'WhatsApp connection settings',
    description: 'Phone number ID, token, webhook, and quick replies',
    group: 'Actions',
    icon: Settings,
    kind: 'action',
    href: `/admin/whatsapp?${ACTION_PARAM}=settings`,
    keywords: ['meta', 'connect whatsapp', 'access token', 'webhook', 'phone number id', 'quick replies'],
  },
  {
    id: 'whatsapp-quick-replies',
    label: 'Manage quick replies',
    description: 'Saved “/” snippets for the WhatsApp composer',
    group: 'Actions',
    icon: Zap,
    kind: 'action',
    href: `/admin/whatsapp?${ACTION_PARAM}=settings`,
    keywords: ['shortcuts', 'canned responses', 'templates', 'snippets'],
  },
  {
    id: 'invite-member',
    label: 'Invite a Sales Agent',
    description: 'Opens the invite dialog on the Sales Agents page',
    group: 'Actions',
    icon: UserPlus,
    kind: 'action',
    href: `/admin/sales-agents?${ACTION_PARAM}=invite`,
    keywords: ['add user', 'add teammate', 'invite', 'team', 'members', 'access'],
  },
  {
    id: 'change-password',
    label: 'Change my password',
    description: 'Jumps to Settings → Login & security',
    group: 'Actions',
    icon: KeyRound,
    kind: 'action',
    href: `/admin/settings?${TAB_PARAM}=security`,
    keywords: ['reset password', 'security', 'credentials', 'update password'],
  },
  {
    id: 'team-members',
    label: 'Manage Sales Agents',
    description: 'Permissions, performance, routing, and pending invites',
    group: 'Actions',
    icon: Users,
    kind: 'action',
    href: `/admin/sales-agents`,
    keywords: ['permissions', 'staff', 'team', 'sales agents'],
  },
  {
    id: 'toggle-theme',
    label: 'Toggle dark mode',
    description: 'Switch between light and dark theme',
    group: 'Actions',
    icon: Palette,
    kind: 'action',
    href: `?${ACTION_PARAM}=toggle-theme`,
    keywords: ['theme', 'dark', 'light', 'appearance'],
  },
  {
    id: 'accent-color',
    label: 'Change accent color',
    description: 'Jumps to Settings → Appearance (branding)',
    group: 'Actions',
    icon: Palette,
    kind: 'action',
    href: `/admin/settings?${TAB_PARAM}=appearance`,
    keywords: ['accent', 'color theme', 'brand color', 'appearance', 'branding'],
  },
  {
    id: 'branding',
    label: 'Branding',
    description: 'Appearance and business profile branding',
    group: 'Actions',
    icon: Palette,
    kind: 'action',
    href: `/admin/settings?${TAB_PARAM}=appearance`,
    keywords: ['brand', 'logo', 'colors', 'identity'],
  },
  {
    id: 'view-upcoming',
    label: 'View upcoming appointments',
    description: 'Schedule → upcoming list',
    group: 'Actions',
    icon: ListChecks,
    kind: 'action',
    href: `/admin/calendar?${ACTION_PARAM}=upcoming`,
    keywords: ['next viewings', 'agenda', 'whats next', 'upcoming'],
  },
  {
    id: 'open-tickets',
    label: 'Open support tickets',
    description: 'Client portal support requests',
    group: 'Actions',
    icon: Ticket,
    kind: 'action',
    href: '/admin/tickets',
    keywords: ['support', 'help desk'],
  },
  {
    id: 'website-knowledge-import',
    label: 'Import website knowledge',
    description: 'Crawl your website and import content into the AI Knowledge Base',
    group: 'Actions',
    icon: Globe,
    kind: 'action',
    href: `/admin/settings?${TAB_PARAM}=website-knowledge`,
    keywords: ['website import', 'crawl', 'scrape', 'website content', 'import website', 'auto knowledge'],
  },
  {
    id: 'mark-notifications-read',
    label: 'Notifications inbox',
    description: 'Review and mark alerts as read',
    group: 'Actions',
    icon: Bell,
    kind: 'action',
    href: '/admin/notifications',
    keywords: ['alerts', 'mark all read', 'unread'],
  },
  {
    id: 'edit-website',
    label: 'Edit website',
    description: 'Open the public site builder',
    group: 'Actions',
    icon: Globe,
    kind: 'action',
    href: '/admin/website',
    keywords: ['site builder', 'landing page', 'customize site'],
  },
  {
    id: 'client-portal',
    label: 'My Estate (client portal)',
    description: 'Open the public client portal',
    group: 'Actions',
    icon: User,
    kind: 'action',
    href: '/portal',
    keywords: ['portal', 'client area', 'bookings'],
  },
]

/**
 * Rank a command against a query.
 *
 * Scoring is deliberately simple and predictable: exact label match beats
 * prefix match beats substring match beats keyword match. Returning `null`
 * excludes the item entirely.
 */
export function scoreCommand(item: CommandItem, rawQuery: string): number | null {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return 0

  const label = item.label.toLowerCase()
  const description = (item.description || '').toLowerCase()
  const group = item.group.toLowerCase()

  if (label === query) return 100
  if (label.startsWith(query)) return 90
  if (label.includes(query)) return 75

  for (const keyword of item.keywords || []) {
    const k = keyword.toLowerCase()
    if (k === query) return 85
    if (k.startsWith(query)) return 70
    if (k.includes(query)) return 60
  }

  if (group.includes(query)) return 45
  if (description.includes(query)) return 40

  // Token-wise fallback: "create listing" should still match
  // "Create new listing".
  const tokens = query.split(/\s+/).filter(Boolean)
  if (tokens.length > 1) {
    const haystack = `${label} ${description} ${group} ${(item.keywords || []).join(' ')}`
    if (tokens.every((token) => haystack.includes(token))) return 35
  }

  return null
}

export function searchCommands(query: string, limit = 8): CommandItem[] {
  if (!query.trim()) {
    // Default view: the most useful actions plus core pages.
    return [
      ...COMMANDS.filter((c) => c.kind === 'action').slice(0, 4),
      ...COMMANDS.filter((c) => c.group === 'Navigation').slice(0, 4),
    ]
  }

  return COMMANDS.map((item) => ({ item, score: scoreCommand(item, query) }))
    .filter((entry): entry is { item: CommandItem; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
    .slice(0, limit)
    .map((entry) => entry.item)
}
