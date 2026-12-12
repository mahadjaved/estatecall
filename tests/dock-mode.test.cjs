const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve, dirname } = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const root = resolve(__dirname, '..')

function createLoader(stubs = {}, globals = {}) {
  const cache = new Map()
  function load(filePath) {
    const full = resolve(root, filePath)
    if (cache.has(full)) return cache.get(full).exports
    const mod = { exports: {} }
    cache.set(full, mod)
    const source = readFileSync(full, 'utf8')
    const js = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText

    function resolveLocal(baseDir, spec) {
      const candidates = [
        resolve(baseDir, spec),
        resolve(baseDir, `${spec}.ts`),
        resolve(baseDir, `${spec}.tsx`),
        resolve(baseDir, spec, 'index.ts'),
        resolve(baseDir, spec, 'index.tsx'),
      ]
      for (const c of candidates) {
        try {
          readFileSync(c)
          return c
        } catch {}
      }
      return null
    }

    function req(name) {
      if (name in stubs) return stubs[name]
      if (name.endsWith('.css')) return {}
      if (name.startsWith('@/')) {
        const sub = name.slice(2)
        const resolved = resolveLocal(resolve(root, 'src'), sub)
        if (resolved) return load(resolved)
      }
      if (name.startsWith('.')) {
        const resolved = resolveLocal(dirname(full), name)
        if (resolved) return load(resolved)
      }
      return require(name)
    }

    new Function('require', 'module', 'exports', ...Object.keys(globals), js)(
      req,
      mod,
      mod.exports,
      ...Object.values(globals)
    )
    return mod.exports
  }
  return load
}

test('settings discovery finds dock-navigation registration in experimental category', () => {
  const load = createLoader()
  const { discoverSettingModules } = load('src/lib/settings-registry/discover.ts')
  const specifiers = discoverSettingModules()
  assert.ok(specifiers.includes('components/settings/registrations/dock-navigation'))

  const reg = load('src/components/settings/registrations/dock-navigation.setting.tsx')
  assert.equal(reg.setting.category.id, 'experimental')
  assert.equal(reg.setting.key, 'dock-navigation')
  assert.equal(reg.setting.order, 3)

  const html = renderToStaticMarkup(React.createElement(reg.default))
  assert.match(html, /Bottom dock/)
  assert.match(html, /aria-label="Bottom dock"/)
})

test('experimental sticky-sidebar setting stays intact and notes when dock mode is active', () => {
  const load = createLoader({
    '@/hooks/use-sticky-sidebar': {
      useStickySidebar: () => true,
      STICKY_SIDEBAR_STORAGE_KEY: 'estatecall_sidebar_sticky',
      STICKY_SIDEBAR_EVENT: 'estatecall:sticky-sidebar-preference',
    },
    '@/hooks/use-dock-mode': {
      useDockMode: () => true,
    },
    '@/components/dashboard-preferences-sync': {
      saveDashboardPreference: () => {},
    },
  })
  const reg = load('src/components/settings/registrations/experimental.setting.tsx')
  assert.equal(reg.setting.category.id, 'experimental')
  assert.equal(reg.setting.key, 'sticky-sidebar')
  const html = renderToStaticMarkup(React.createElement(reg.default))
  assert.match(html, /Sticky sidebar/)
})

test('persistDockMode updates localStorage, document attribute, and event listeners', () => {
  const store = new Map()
  const attrs = new Map()
  const events = []

  class FakeCustomEvent {
    constructor(type, init) {
      this.type = type
      this.detail = init?.detail
    }
  }

  const globals = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    document: {
      documentElement: {
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
      },
    },
    window: {
      dispatchEvent: (ev) => events.push(ev),
    },
    CustomEvent: FakeCustomEvent,
  }

  const load = createLoader({}, globals)
  const { persistDockMode, DOCK_MODE_STORAGE_KEY, DOCK_MODE_EVENT } = load('src/hooks/use-dock-mode.ts')

  persistDockMode(true)
  assert.equal(store.get(DOCK_MODE_STORAGE_KEY), 'true')
  assert.equal(attrs.get('data-dock'), 'true')
  assert.equal(events.at(-1).type, DOCK_MODE_EVENT)
  assert.equal(events.at(-1).detail, true)

  persistDockMode(false)
  assert.equal(store.get(DOCK_MODE_STORAGE_KEY), 'false')
  assert.equal(attrs.has('data-dock'), false)
  assert.equal(events.at(-1).detail, false)
})

test('Dock component renders items, separators, active indicator dot, badge, and left-click menu logic', () => {
  const load = createLoader()
  const Dock = load('src/components/dock/Dock.tsx').default

  const html = renderToStaticMarkup(
    React.createElement(Dock, {
      position: 'bottom',
      theme: 'dark',
      accentColor: '#0d7377',
      items: [
        { label: 'Overview', icon: React.createElement('span', null, 'O'), active: true, onClick: () => {} },
        { separator: true },
        {
          label: 'Account',
          icon: React.createElement('span', null, 'U'),
          badge: 3,
          menu: [{ label: 'Settings', onClick: () => {} }],
        },
      ],
    })
  )

  assert.match(html, /role="toolbar"/)
  assert.match(html, /class="dock dock--bottom"/)
  assert.match(html, /aria-label="Overview"/)
  assert.match(html, /class="dock-separator"/)
  assert.match(html, /class="dock-dot"/)
  assert.match(html, /class="dock-badge">3<\/span>/)
  assert.match(html, /aria-haspopup="menu"/)

  const dockSource = readFileSync(resolve(root, 'src/components/dock/Dock.tsx'), 'utf8')
  assert.match(dockSource, /if \(!item\.onClick && item\.menu\?\.length\)/)
})

test('DashboardSidebar disables itself when dock mode is active and renders normally when off', () => {
  const user = { id: 'u1', email: 'agent@example.com', user_metadata: { full_name: 'Alex Agent' } }

  const offLoad = createLoader({
    '@/hooks/use-dock-mode': { useDockMode: () => false },
    'next/navigation': {
      usePathname: () => '/admin',
      useSearchParams: () => new URLSearchParams(),
      useRouter: () => ({ push: () => {}, refresh: () => {} }),
    },
    'next-themes': { useTheme: () => ({ resolvedTheme: 'light', setTheme: () => {} }) },
    '@/hooks/use-business-access': { useBusinessAccess: () => ({ can: () => true }) },
    '@/hooks/use-website-enabled': { useWebsiteEnabled: () => ({ websiteEnabled: true }) },
    '@/hooks/use-unread-notifications': { useUnreadNotifications: () => 0 },
    '@/hooks/use-sticky-sidebar': { useStickySidebar: () => false },
    '@/lib/supabase/client': { createClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) },
  })
  const SidebarOff = offLoad('src/app/(dashboard)/sidebar.tsx').default
  const sidebarHtmlOff = renderToStaticMarkup(React.createElement(SidebarOff, { user }))
  assert.match(sidebarHtmlOff, /data-slot="sidebar"/)
  assert.match(sidebarHtmlOff, /Overview/)

  const onLoad = createLoader({
    '@/hooks/use-dock-mode': { useDockMode: () => true },
  })
  const SidebarOn = onLoad('src/app/(dashboard)/sidebar.tsx').default
  const sidebarHtmlOn = renderToStaticMarkup(React.createElement(SidebarOn, { user }))
  assert.equal(sidebarHtmlOn, '')
})

test('DashboardDock renders CRM sections, active route indicator, and hides gated/disabled modules', () => {
  const user = { id: 'u1', email: 'agent@example.com', user_metadata: { full_name: 'Alex Agent' } }
  const denied = new Set(['logs', 'sales_agents'])

  const load = createLoader({
    '@/hooks/use-dock-mode': { useDockMode: () => true },
    'next/navigation': {
      usePathname: () => '/admin/settings',
      useSearchParams: () => new URLSearchParams('tab=experimental'),
      useRouter: () => ({ push: () => {}, refresh: () => {} }),
    },
    'next-themes': { useTheme: () => ({ resolvedTheme: 'dark', setTheme: () => {} }) },
    '@/hooks/use-accent-theme': {
      useAccentTheme: () => ({ accent: { kind: 'preset', id: 'teal', hex: '#0d7377' }, hex: '#0d7377' }),
    },
    '@/hooks/use-business-access': { useBusinessAccess: () => ({ can: (perm) => !denied.has(perm) }) },
    '@/hooks/use-website-enabled': { useWebsiteEnabled: () => ({ websiteEnabled: false }) },
    '@/hooks/use-unread-notifications': { useUnreadNotifications: () => 0 },
    '@/lib/supabase/client': { createClient: () => ({ auth: { signOut: async () => {} } }) },
  })

  const DashboardDock = load('src/app/(dashboard)/dock.tsx').default
  const html = renderToStaticMarkup(React.createElement(DashboardDock, { user }))

  assert.match(html, /role="toolbar"/)
  assert.match(html, /aria-label="Overview"/)
  assert.match(html, /aria-label="Settings"/)
  assert.match(html, /aria-label="Account \(agent@example\.com\)"/)
  assert.match(html, /class="dock-dot"/)
  // Hidden when websiteEnabled is false or permission denied
  assert.doesNotMatch(html, /aria-label="Listings"/)
  assert.doesNotMatch(html, /aria-label="Logs"/)
  assert.doesNotMatch(html, /aria-label="Sales Agents"/)

  // Also verify DashboardDock renders empty when dock mode is false
  const disabledLoad = createLoader({ '@/hooks/use-dock-mode': { useDockMode: () => false } })
  const DisabledDock = disabledLoad('src/app/(dashboard)/dock.tsx').default
  assert.equal(renderToStaticMarkup(React.createElement(DisabledDock, { user })), '')
})

test('DashboardMain and DashboardHeader adjust gutters and bottom clearance in dock mode', () => {
  function renderMain(pathname, { dock, collapsed = true, sticky = false, destination = null }) {
    const load = createLoader({
      'next/navigation': { usePathname: () => pathname },
      '@/components/dashboard-navigation-progress': { useDashboardDestination: () => destination },
      '@/hooks/use-dock-mode': { useDockMode: () => dock },
      '@/hooks/use-sidebar-collapsed': { useSidebarCollapsed: () => collapsed },
      '@/hooks/use-sticky-sidebar': { useStickySidebar: () => sticky },
    })
    const DashboardMain = load('src/app/(dashboard)/main-container.tsx').default
    return renderToStaticMarkup(React.createElement(DashboardMain, null, React.createElement('div', null, 'Body')))
  }

  // Standard scrollable route
  const mainSidebarCollapsed = renderMain('/admin', { dock: false, collapsed: true, sticky: false })
  for (const token of ['pl-3', 'pr-4', 'pb-4', 'pt-20']) {
    assert.match(mainSidebarCollapsed, new RegExp(`\\b${token}\\b`))
  }
  assert.doesNotMatch(mainSidebarCollapsed, /pb-24/)

  const mainDock = renderMain('/admin', { dock: true, collapsed: true, sticky: false })
  assert.match(mainDock, /pb-24/)
  assert.match(mainDock, /lg:pb-28/)
  assert.match(mainDock, /px-4/)
  assert.doesNotMatch(mainDock, /pl-3 pr-4/)

  const clientDestination = new URL('https://example.com/admin/leads')
  const loadingClients = renderMain('/admin', { dock: true, destination: clientDestination })
  assert.match(loadingClients, /Loading clients/)
  assert.match(loadingClients, /class="hidden"><div>Body<\/div>/)

  const settingsDestination = new URL('https://example.com/admin/settings?tab=appearance')
  const loadingSettingsTab = renderMain('/admin/settings', { dock: true, destination: settingsDestination })
  assert.match(loadingSettingsTab, /Loading page/)
  assert.match(loadingSettingsTab, /class="contents"><div>Body<\/div>/)

  // Full-bleed routes (/admin/whatsapp and /admin/website) reserve bottom clearance for dock
  const waSidebar = renderMain('/admin/whatsapp', { dock: false })
  assert.doesNotMatch(waSidebar, /pb-\[5\.25rem\]/)

  const waDock = renderMain('/admin/whatsapp', { dock: true })
  assert.match(waDock, /pb-\[5\.25rem\]/)
  assert.doesNotMatch(waDock, /pt-16/)

  const siteDock = renderMain('/admin/website', { dock: true })
  assert.match(siteDock, /pb-\[5\.25rem\]/)
  assert.match(siteDock, /pt-16/)

  // Header aligns symmetrically in dock mode even when sidebar was previously collapsed
  const headerLoad = createLoader({
    'next/navigation': { usePathname: () => '/admin' },
    '@/hooks/use-dock-mode': { useDockMode: () => true },
    '@/hooks/use-sidebar-collapsed': { useSidebarCollapsed: () => true },
    '@/hooks/use-sticky-sidebar': { useStickySidebar: () => false },
    '@/components/mode-toggle': { ModeToggle: () => null },
    '@/components/global-search': { GlobalSearch: () => null },
    '@/components/notifications-bell': { NotificationsBell: () => null },
  })
  const DashboardHeader = headerLoad('src/app/(dashboard)/header.tsx').default
  const headerHtml = renderToStaticMarkup(React.createElement(DashboardHeader))
  assert.match(headerHtml, /px-4 lg:px-8/)
  assert.doesNotMatch(headerHtml, /pl-3 pr-4/)
})

test('the top blur watches the element that actually scrolls', () => {
  const header = readFileSync(resolve(root, 'src/app/(dashboard)/header.tsx'), 'utf8')
  const main = readFileSync(resolve(root, 'src/app/(dashboard)/main-container.tsx'), 'utf8')

  // The dashboard scrolls an inner <main>, not the window. A page-targeted
  // blur would read window.scrollY (always 0 here) and never reveal.
  assert.match(header, /const MAIN_SCROLLER = '\[data-dashboard-scroll\]'/)
  assert.match(header, /container=\{MAIN_SCROLLER\}/)

  // Full-bleed and standard routes share one scroll element.
  const hooks = main.match(/<main\s+data-dashboard-scroll/g) || []
  assert.equal(hooks.length, 1)
})

test('header drives the progressive top blur from scroll instead of a threshold fade', () => {
  const header = readFileSync(resolve(root, 'src/app/(dashboard)/header.tsx'), 'utf8')

  // The old implementation toggled a gradient overlay on and off at
  // scrollTop > 2, which read as a snap. The blur now ramps with scroll.
  assert.doesNotMatch(header, /scroll-fade-top/)
  assert.doesNotMatch(header, /setScrolled/)

  assert.match(header, /<GradualBlur/)
  assert.match(header, /scrollReveal/)
  assert.match(header, /position="top"/)
  // No tint: a wash over the blurred band is visible as a colour haze in
  // light mode, so the ramp is pure blur. Only its reach is themed.
  assert.doesNotMatch(header, /--scroll-blur-tint/)
  assert.match(header, /tint="transparent"/)
  assert.match(header, /height="var\(--scroll-blur-reach\)"/)
  // A multi-layer ramp, not a single blur band.
  const layers = header.match(/layers=\{(\d+)\}/)
  assert.ok(layers && Number(layers[1]) >= 3, 'the top blur should stack several layers')
})

test('preferences API supports dock_mode and gracefully degrades when DB column is unmigrated', async () => {
  function mockSupabase({ hasDockColumn }) {
    const row = {
      theme: 'light',
      accent: 'teal',
      font: 'inter',
      sidebar_collapsed: false,
      sidebar_sticky: false,
      compact_mode: false,
      ...(hasDockColumn ? { dock_mode: true } : {}),
    }

    return {
      from() {
        let selected = ''
        let op = 'select'
        let pendingPayload = null
        const chain = {
          select(cols) {
            selected = cols
            return chain
          },
          upsert(payload) {
            op = 'upsert'
            pendingPayload = payload
            return chain
          },
          eq() {
            return chain
          },
          async maybeSingle() {
            if (!hasDockColumn && selected.includes('dock_mode')) {
              return { data: null, error: { message: 'column user_dashboard_preferences.dock_mode does not exist' } }
            }
            return { data: { ...row }, error: null }
          },
          async single() {
            if (!hasDockColumn && (selected.includes('dock_mode') || (pendingPayload && 'dock_mode' in pendingPayload))) {
              return { data: null, error: { message: 'column user_dashboard_preferences.dock_mode does not exist' } }
            }
            const next = { ...row }
            if (op === 'upsert' && pendingPayload) {
              for (const [k, v] of Object.entries(pendingPayload)) {
                if (k !== 'user_id' && k !== 'updated_at') next[k] = v
              }
            }
            return { data: next, error: null }
          },
        }
        return chain
      },
    }
  }

  // Case 1: migrated DB with dock_mode column
  {
    const load = createLoader({
      '@/lib/supabase/server': {
        createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
      },
      '@/lib/whatsapp/supabase': {
        createServiceClient: () => mockSupabase({ hasDockColumn: true }),
      },
    })
    const route = load('src/app/api/account/preferences/route.ts')

    const getRes = await route.GET()
    assert.equal(getRes.status, 200)
    const getJson = await getRes.json()
    assert.equal(getJson.preferences.dock_mode, true)

    const patchReq = new Request('http://localhost/api/account/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dock_mode: false }),
    })
    const patchRes = await route.PATCH(patchReq)
    assert.equal(patchRes.status, 200)
    const patchJson = await patchRes.json()
    assert.equal(patchJson.preferences.dock_mode, false)
  }

  // Case 2: unmigrated DB without dock_mode column
  {
    const load = createLoader({
      '@/lib/supabase/server': {
        createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
      },
      '@/lib/whatsapp/supabase': {
        createServiceClient: () => mockSupabase({ hasDockColumn: false }),
      },
    })
    const route = load('src/app/api/account/preferences/route.ts')

    const getRes = await route.GET()
    assert.equal(getRes.status, 200)
    const getJson = await getRes.json()
    assert.equal(getJson.preferences.dock_mode, false)
    assert.equal(getJson.preferences.theme, 'light')

    // Mixed patch saves valid migrated fields even if dock_mode column is absent
    const mixedReq = new Request('http://localhost/api/account/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'dark', dock_mode: true }),
    })
    const mixedRes = await route.PATCH(mixedReq)
    assert.equal(mixedRes.status, 200)
    const mixedJson = await mixedRes.json()
    assert.equal(mixedJson.preferences.theme, 'dark')

    // Dock-only patch returns clean 503 when unmigrated
    const onlyReq = new Request('http://localhost/api/account/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dock_mode: true }),
    })
    const onlyRes = await route.PATCH(onlyReq)
    assert.equal(onlyRes.status, 503)
  }
})

test('boot script and globals.css suppress pre-hydration sidebar flash when dock mode is on', () => {
  const load = createLoader()
  const { DockModeBootScript } = load('src/components/dock-mode-boot-script.tsx')
  const html = renderToStaticMarkup(React.createElement(DockModeBootScript))
  assert.match(html, /estatecall_dock_mode/)
  assert.match(html, /data-dock/)

  const css = readFileSync(resolve(root, 'src/styles/globals.css'), 'utf8')
  assert.match(css, /html\[data-dock="true"\] \[data-slot="sidebar"\]/)
  assert.match(css, /html\[data-dock="true"\] \[data-slot="mobile-sidebar-trigger"\]/)
})

test('dark glass and dock tokens are pure neutral with no purple tint, and header page pill uses a detached tooltip', () => {
  const css = readFileSync(resolve(root, 'src/styles/globals.css'), 'utf8')
  const dockTsx = readFileSync(resolve(root, 'src/components/dock/Dock.tsx'), 'utf8')

  // None of the old violet-tinted dark tokens remain
  assert.doesNotMatch(css, /rgba\(38,\s*35,\s*46/)
  assert.doesNotMatch(css, /rgba\(48,\s*45,\s*57/)
  assert.doesNotMatch(css, /rgba\(46,\s*43,\s*55/)
  assert.doesNotMatch(dockTsx, /rgba\(38,\s*35,\s*46/)
  assert.doesNotMatch(dockTsx, /#3a3644|#27242f|#2a2731/)

  // Header page indicator keeps a fixed h-9 pill and renders a detached popover-surface tooltip
  const headerLoad = createLoader({
    'next/navigation': { usePathname: () => '/admin/flows' },
    '@/hooks/use-dock-mode': { useDockMode: () => true },
    '@/hooks/use-sidebar-collapsed': { useSidebarCollapsed: () => false },
    '@/hooks/use-sticky-sidebar': { useStickySidebar: () => false },
    '@/components/mode-toggle': { ModeToggle: () => null },
    '@/components/global-search': { GlobalSearch: () => null },
    '@/components/notifications-bell': { NotificationsBell: () => null },
  })
  const DashboardHeader = headerLoad('src/app/(dashboard)/header.tsx').default
  const headerHtml = renderToStaticMarkup(React.createElement(DashboardHeader))
  assert.match(headerHtml, /Flows/)
  assert.match(headerHtml, /role="tooltip"/)
  assert.match(headerHtml, /popover-surface/)
  assert.doesNotMatch(headerHtml, /grid-rows-\[0fr\]/)
})
