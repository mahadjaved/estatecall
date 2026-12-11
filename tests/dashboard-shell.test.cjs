const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve, dirname } = require('node:path')
const ts = require('typescript')
const React = require('react')
const { JSDOM } = require('jsdom')

/**
 * Dashboard shell regression test.
 *
 * The sidebar used to be a hand-rolled shadcn-style primitive. It is now
 * Watermelon's `Sidebar`, which collapses to an *icon rail* rather than
 * sliding off-canvas, marks the collapsed state with `data-collapsible` rather
 * than `data-state`, and expresses the floating/flush panel as a `variant`.
 *
 * These are the properties the shell depends on:
 *
 *  - a collapsed sidebar must stay on screen, because the rail carries the
 *    control that expands it again,
 *  - collapsing must still round-trip through `estatecall_sidebar_collapsed`
 *    and the `estatecall:sidebar-preference` event, because the header and the
 *    content column read that state,
 *  - the sticky preference must still pick the flush panel.
 */

const root = resolve(__dirname, '..')

/* ------------------------------------------------------------------ DOM */

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
})

const g = globalThis
g.window = dom.window
g.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
  writable: true,
})

for (const key of Object.getOwnPropertyNames(dom.window)) {
  if (key in globalThis) continue
  if (key.startsWith('_')) continue
  const descriptor = Object.getOwnPropertyDescriptor(dom.window, key)
  if (!descriptor) continue
  try {
    Object.defineProperty(globalThis, key, descriptor)
  } catch {
    /* some window properties are not redefinable — safe to skip */
  }
}

g.Event = dom.window.Event
g.CustomEvent = dom.window.CustomEvent
g.MouseEvent = dom.window.MouseEvent
g.KeyboardEvent = dom.window.KeyboardEvent
g.HTMLElement = dom.window.HTMLElement
g.Element = dom.window.Element
g.Node = dom.window.Node
g.SVGElement = dom.window.SVGElement
g.MutationObserver = dom.window.MutationObserver
g.getComputedStyle = dom.window.getComputedStyle
g.requestAnimationFrame = (cb) => dom.window.setTimeout(() => cb(Date.now()), 16)
g.cancelAnimationFrame = (id) => dom.window.clearTimeout(id)
g.IS_REACT_ACT_ENVIRONMENT = true

if (!dom.window.requestAnimationFrame) {
  dom.window.requestAnimationFrame = (cb) =>
    dom.window.setTimeout(() => cb(Date.now()), 16)
  dom.window.cancelAnimationFrame = (id) => dom.window.clearTimeout(id)
}
if (!dom.window.HTMLElement.prototype.scrollIntoView) {
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
g.ResizeObserver = ResizeObserverStub
dom.window.ResizeObserver = ResizeObserverStub

/* jsdom has no `matchMedia`. The sidebar asks for the mobile breakpoint, so
   the stub answers "desktop" — that is the branch the shell renders in. */
if (!dom.window.matchMedia) {
  const matchMedia = (query) => ({
    media: query,
    matches: false,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false
    },
  })
  dom.window.matchMedia = matchMedia
  g.matchMedia = matchMedia
}

/* --------------------------------------------------------------- loader */

function createLoader(stubs = {}) {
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

    new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
    return mod.exports
  }
  return load
}

/* ---------------------------------------------------------------- setup */

const USER = {
  id: 'u1',
  email: 'agent@example.com',
  user_metadata: { full_name: 'Alex Agent' },
}

function loadDashboardSidebar({ sticky = false, saved = [] } = {}) {
  const load = createLoader({
    '@/hooks/use-dock-mode': { useDockMode: () => false },
    'next/navigation': {
      usePathname: () => '/admin',
      useSearchParams: () => new URLSearchParams(),
      useRouter: () => ({ push: () => {}, refresh: () => {} }),
    },
    'next/link': ({ href, children, ...props }) =>
      React.createElement(
        'a',
        { href: typeof href === 'string' ? href : '#', ...props },
        children
      ),
    'next-themes': {
      useTheme: () => ({ resolvedTheme: 'light', setTheme: () => {} }),
    },
    '@/hooks/use-business-access': {
      useBusinessAccess: () => ({ can: () => true }),
    },
    '@/hooks/use-website-enabled': {
      useWebsiteEnabled: () => ({ websiteEnabled: true }),
    },
    '@/hooks/use-unread-notifications': () => 0,
    '@/hooks/use-unread-notifications': { useUnreadNotifications: () => 0 },
    '@/hooks/use-sticky-sidebar': { useStickySidebar: () => sticky },
    '@/lib/supabase/client': {
      createClient: () => ({
        auth: {
          getUser: async () => ({ data: { user: null } }),
          signOut: async () => {},
        },
      }),
    },
    '@/components/dashboard-preferences-sync': {
      saveDashboardPreference: (prefs) => saved.push(prefs),
    },
  })
  return load('src/app/(dashboard)/sidebar.tsx').default
}

async function renderSidebar(Sidebar) {
  const { createRoot } = require('react-dom/client')
  const container = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(container)
  const reactRoot = createRoot(container)
  await React.act(async () => {
    reactRoot.render(React.createElement(Sidebar, { user: USER }))
  })
  return { container, reactRoot }
}

/* ---------------------------------------------------------------- tests */

test('a collapsed dashboard sidebar stays on screen as an icon rail', async () => {
  dom.window.localStorage.setItem('estatecall_sidebar_collapsed', 'true')
  const Sidebar = loadDashboardSidebar()
  const { container, reactRoot } = await renderSidebar(Sidebar)

  try {
    const root = container.querySelector('[data-slot="sidebar"]')
    assert.ok(root, 'the sidebar renders')

    // The rail, not an off-canvas panel: `collapsible="icon"` keeps the
    // collapsed panel in the layout so the expand control stays reachable.
    assert.equal(
      root.getAttribute('data-collapsible'),
      'icon',
      'the collapsed sidebar keeps an icon rail instead of sliding off-canvas'
    )

    const expand = container.querySelector('button[aria-label="Expand sidebar"]')
    assert.ok(expand, 'the collapsed rail carries the control that expands it')
  } finally {
    await React.act(async () => reactRoot.unmount())
    dom.window.localStorage.removeItem('estatecall_sidebar_collapsed')
  }
})

test('collapsing the sidebar persists the preference and broadcasts it', async () => {
  dom.window.localStorage.removeItem('estatecall_sidebar_collapsed')
  const saved = []
  const Sidebar = loadDashboardSidebar({ saved })
  const events = []
  const listener = (event) => events.push(event)
  dom.window.addEventListener('estatecall:sidebar-preference', listener)

  const { container, reactRoot } = await renderSidebar(Sidebar)

  try {
    const collapse = container.querySelector('button[aria-label="Collapse sidebar"]')
    assert.ok(collapse, 'the expanded panel carries the control that collapses it')

    await React.act(async () => {
      collapse.dispatchEvent(
        new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })
      )
    })

    assert.equal(
      dom.window.localStorage.getItem('estatecall_sidebar_collapsed'),
      'true',
      'the collapsed state is persisted for the next session'
    )
    assert.equal(events.length, 1, 'the preference is broadcast once')
    assert.equal(events[0].detail, true, 'the broadcast carries the collapsed flag')
    assert.deepEqual(saved.at(-1), { sidebar_collapsed: true })
  } finally {
    dom.window.removeEventListener('estatecall:sidebar-preference', listener)
    await React.act(async () => reactRoot.unmount())
    dom.window.localStorage.removeItem('estatecall_sidebar_collapsed')
  }
})

test('the sticky preference picks the flush panel and the default the floating one', async () => {
  const Floating = loadDashboardSidebar({ sticky: false })
  const floatingRoot = (await renderSidebar(Floating)).container.querySelector(
    '[data-slot="sidebar"]'
  )
  assert.equal(floatingRoot.getAttribute('data-variant'), 'floating')

  const Sticky = loadDashboardSidebar({ sticky: true })
  const stickyRoot = (await renderSidebar(Sticky)).container.querySelector(
    '[data-slot="sidebar"]'
  )
  assert.equal(stickyRoot.getAttribute('data-variant'), 'sidebar')
})

test('every navigation row keeps an accessible name, in the rail too', async () => {
  dom.window.localStorage.setItem('estatecall_sidebar_collapsed', 'true')
  const Sidebar = loadDashboardSidebar()
  const { container, reactRoot } = await renderSidebar(Sidebar)

  try {
    const links = [...container.querySelectorAll('a[href]')]
    assert.ok(links.length > 0, 'the sidebar renders navigation links')

    for (const link of links) {
      const name = (link.getAttribute('aria-label') || link.textContent || '').trim()
      assert.ok(name.length > 0, `every link has an accessible name: ${link.getAttribute('href')}`)
    }

    // The current page is announced as such.
    const current = container.querySelector('a[aria-current="page"]')
    assert.ok(current, 'the active route is marked with aria-current')
  } finally {
    await React.act(async () => reactRoot.unmount())
    dom.window.localStorage.removeItem('estatecall_sidebar_collapsed')
  }
})

test('the shell reads the collapsed state through Watermelon\'s own attributes', () => {
  const source = readFileSync(resolve(root, 'src/app/(dashboard)/sidebar.tsx'), 'utf8')

  // Watermelon marks the collapsed panel with `data-collapsible`, not the
  // shadcn-era `data-state` the old hand-rolled sidebar used.
  assert.doesNotMatch(source, /group-data-\[state=collapsed\]/)
  assert.match(source, /group-data-\[collapsible=icon\]/)

  // The rail keeps the CRM's accent tint on the active row instead of
  // Watermelon's neutral wash.
  assert.match(source, /data-\[active=true\]:!bg-primary\/10/)

  // The panel sits above the header's page-wide blur, which is fixed at z-10.
  assert.match(source, /className="z-30"/)
})
