const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve, dirname } = require('node:path')
const ts = require('typescript')

const root = resolve(__dirname, '..')

// Same approach as the other suites: transpile the TypeScript source on the
// fly and resolve `@/` and relative imports against the repository.
function createLoader(stubs = {}) {
  const cache = new Map()
  function load(filePath) {
    const full = resolve(root, filePath)
    if (cache.has(full)) return cache.get(full).exports
    const mod = { exports: {} }
    cache.set(full, mod)
    const js = ts.transpileModule(readFileSync(full, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText

    function resolveLocal(baseDir, spec) {
      for (const candidate of [resolve(baseDir, `${spec}.ts`), resolve(baseDir, `${spec}.tsx`)]) {
        try {
          readFileSync(candidate)
          return candidate
        } catch {}
      }
      return null
    }

    function req(name) {
      if (name in stubs) return stubs[name]
      const local = name.startsWith('@/')
        ? resolveLocal(resolve(root, 'src'), name.slice(2))
        : name.startsWith('.')
          ? resolveLocal(dirname(full), name)
          : null
      return local ? load(local) : require(name)
    }

    new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
    return mod.exports
  }
  return load
}

const box = (left, top, right, bottom) => ({ left, top, right, bottom })

// ---------------------------------------------------------------- placement

const placement = createLoader()('src/components/assistant/placement.ts')

// A 1280x800 desktop: the orb is 56px wide and 24px in from the right.
const desktop = { viewportHeight: 800, anchorBottom: 24, orbLeft: 1200, orbRight: 1256 }

test('the orb is anchored above the dock or the phone navigation button', () => {
  const { getAssistantAnchor, ANCHOR_BOTTOM_REM } = placement
  assert.equal(getAssistantAnchor({ dock: false, navButton: false }), 'corner')
  assert.equal(getAssistantAnchor({ dock: false, navButton: true }), 'above-nav-button')
  // Dock mode replaces the navigation button, so the dock wins.
  assert.equal(getAssistantAnchor({ dock: true, navButton: true }), 'above-dock')
  assert.ok(ANCHOR_BOTTOM_REM['above-nav-button'] > ANCHOR_BOTTOM_REM.corner)
  assert.ok(ANCHOR_BOTTOM_REM['above-dock'] > ANCHOR_BOTTOM_REM.corner)
})

test('the dock anchor rests at the corner and lifts only over a measured row', () => {
  const { anchorBottomRem, ANCHOR_BOTTOM_REM } = placement
  // In dock mode the dock itself is measured as a row, so the base is the
  // corner; the worst case stays reserved for the page padding.
  assert.equal(anchorBottomRem('above-dock'), ANCHOR_BOTTOM_REM.corner)
  assert.equal(anchorBottomRem('corner'), 1.5)
  assert.equal(anchorBottomRem('above-nav-button'), 5.25)
  assert.equal(anchorBottomRem('above-dock'), anchorBottomRem('corner'))
})

test('scrolling pages reserve room for the orb and fitted pages do not', () => {
  const { reservesOrbClearance } = placement
  for (const path of ['/admin', '/admin/leads', '/admin/flows/abc', '/admin/settings']) {
    assert.equal(reservesOrbClearance(path), true, path)
  }
  for (const path of ['/admin/whatsapp', '/admin/whatsapp/settings', '/admin/tickets', '/admin/website']) {
    assert.equal(reservesOrbClearance(path), false, path)
  }
  // A prefix only counts on a path boundary.
  assert.equal(reservesOrbClearance('/admin/tickets-archive'), true)
  assert.equal(reservesOrbClearance(null), true)
})

test('with nothing in the way the orb rests at its anchor', () => {
  const geometry = placement.resolveOrbGeometry({ ...desktop, rows: [], scrollAreas: [] })
  assert.deepEqual(geometry, { bottom: 24, clearances: [] })
})

test('the orb rests just above a composer that ends in the corner', () => {
  const composer = box(668, 744, 1280, 800)
  const thread = box(668, 110, 1280, 744)
  const geometry = placement.resolveOrbGeometry({ ...desktop, rows: [composer], scrollAreas: [thread] })
  // 56px of composer plus the gap.
  assert.equal(geometry.bottom, 56 + placement.ORB_GAP)
  // The thread keeps the gap, the orb and some air free under its last message.
  assert.deepEqual(geometry.clearances, [placement.ORB_GAP + placement.ORB_SIZE + placement.ORB_AIR])
})

test('a composer that stops short of the orb does not move it', () => {
  // The inbox with its contact panel open: the composer ends at x=960 and the
  // panel owns the corner.
  const composer = box(668, 744, 960, 800)
  const thread = box(668, 110, 960, 744)
  const contactPanel = box(961, 111, 1280, 800)
  const geometry = placement.resolveOrbGeometry({
    ...desktop,
    rows: [composer],
    scrollAreas: [thread, contactPanel],
  })
  assert.equal(geometry.bottom, 24)
  // The thread is not under the orb; the panel is, by the orb's full reach.
  assert.deepEqual(geometry.clearances, [0, 24 + placement.ORB_SIZE + placement.ORB_AIR])
})

test('the orb follows a composer as it grows', () => {
  const oneLine = placement.resolveOrbGeometry({
    ...desktop,
    rows: [box(668, 744, 1280, 800)],
    scrollAreas: [box(668, 110, 1280, 744)],
  })
  const fourLines = placement.resolveOrbGeometry({
    ...desktop,
    rows: [box(668, 684, 1280, 800)],
    scrollAreas: [box(668, 110, 1280, 684)],
  })
  assert.equal(fourLines.bottom - oneLine.bottom, 60)
  // The thread shrank by the same amount, so its clearance is unchanged.
  assert.deepEqual(fourLines.clearances, oneLine.clearances)
})

test('stacked rows are cleared together, in any order', () => {
  // A composer grown to 100px with an attachment strip on top. At its anchor
  // the orb only touches the composer; clearing that brings it against the
  // strip, which then has to be cleared as well.
  const composer = box(668, 700, 1280, 800)
  const attachment = box(668, 640, 1280, 700)
  const expected = 800 - 640 + placement.ORB_GAP
  for (const rows of [[composer, attachment], [attachment, composer]]) {
    assert.equal(placement.resolveOrbGeometry({ ...desktop, rows, scrollAreas: [] }).bottom, expected)
  }
})

test('rows the orb would not touch are left alone', () => {
  const toolbar = box(0, 0, 1280, 56)
  const hidden = box(0, 0, 0, 0)
  const belowTheFold = box(668, 820, 1280, 876)
  const geometry = placement.resolveOrbGeometry({
    ...desktop,
    rows: [toolbar, hidden, belowTheFold],
    scrollAreas: [],
  })
  assert.equal(geometry.bottom, 24)
})

test('a higher anchor wins over a low row, and the thread makes up the difference', () => {
  // A phone: the orb already sits above the navigation button, well clear of
  // a 56px composer at the bottom edge.
  const geometry = placement.resolveOrbGeometry({
    viewportHeight: 844,
    anchorBottom: 84,
    orbLeft: 314,
    orbRight: 370,
    rows: [box(0, 788, 390, 844)],
    scrollAreas: [box(0, 110, 390, 788)],
  })
  assert.equal(geometry.bottom, 84)
  assert.deepEqual(geometry.clearances, [84 + placement.ORB_SIZE + placement.ORB_AIR - 56])
})

test('in dock mode the orb clears a composer that ends above the dock', () => {
  const geometry = placement.resolveOrbGeometry({
    viewportHeight: 800,
    anchorBottom: 88,
    orbLeft: 1200,
    orbRight: 1256,
    rows: [box(400, 660, 1280, 716)],
    scrollAreas: [box(400, 110, 1280, 660)],
  })
  assert.equal(geometry.bottom, 800 - 660 + placement.ORB_GAP)
  assert.deepEqual(geometry.clearances, [placement.ORB_GAP + placement.ORB_SIZE + placement.ORB_AIR])
})

test('a dock that stops short of the orb leaves it tucked in the corner', () => {
  // 1440px wide: the centred dock ends at x=1140, well left of the orb.
  const geometry = placement.resolveOrbGeometry({
    viewportHeight: 800,
    anchorBottom: 24,
    orbLeft: 1360,
    orbRight: 1416,
    rows: [box(300, 728, 1140, 788)],
    scrollAreas: [],
  })
  assert.equal(geometry.bottom, 24)
})

test('a dock reaching under the orb lifts it just above the dock', () => {
  // The dock spans x=600..1440 and the orb sits over it at 1360..1416, so
  // the orb has to clear the dock's top (72px from the bottom edge).
  const geometry = placement.resolveOrbGeometry({
    viewportHeight: 800,
    anchorBottom: 24,
    orbLeft: 1360,
    orbRight: 1416,
    rows: [box(600, 728, 1440, 788)],
    scrollAreas: [],
  })
  assert.equal(geometry.bottom, 72 + placement.ORB_GAP)
})

test('scroll areas the orb does not cover get no clearance', () => {
  const geometry = placement.resolveOrbGeometry({
    ...desktop,
    rows: [],
    scrollAreas: [
      box(900, 100, 1280, 600), // ends above the orb
      box(0, 100, 1100, 800), // left of the orb
      box(0, 0, 0, 0), // hidden
      box(1100, 760, 1280, 800), // shorter than the orb's reach
    ],
  })
  // The last one is capped at its own height.
  assert.deepEqual(geometry.clearances, [0, 0, 0, 40])
})

// ------------------------------------------------------------ page container

function renderMain(pathname, { available, dock = false, phone = false, collapsed = false }) {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const load = createLoader({
    'next/navigation': { usePathname: () => pathname },
    '@/hooks/use-dock-mode': { useDockMode: () => dock },
    '@/hooks/use-sidebar-collapsed': { useSidebarCollapsed: () => collapsed },
    '@/hooks/use-sticky-sidebar': { useStickySidebar: () => false },
    '@/hooks/use-assistant-access': { useAssistantAccess: () => ({ available, isOwner: true }) },
    '@/components/ui/sidebar': { useIsMobile: () => phone },
  })
  const DashboardMain = load('src/app/(dashboard)/main-container.tsx').default
  const html = renderToStaticMarkup(React.createElement(DashboardMain, null, React.createElement('p', null, 'Body')))
  // The class list of the element that wraps the page.
  return html.match(/<div class="([^"]*)"><p>Body/)[1]
}

test('without the orb the page container is exactly what it was before', () => {
  for (const pathname of ['/admin/leads', '/admin/tickets']) {
    assert.equal(
      renderMain(pathname, { available: false }),
      'container mx-auto px-4 pt-20 lg:px-8 pb-4 lg:pb-8'
    )
    assert.equal(
      renderMain(pathname, { available: false, collapsed: true }),
      'w-full max-w-[1400px] mx-auto pl-3 pr-4 pb-4 pt-20 lg:pr-8 lg:pb-8'
    )
    assert.equal(
      renderMain(pathname, { available: false, dock: true }),
      'container mx-auto px-4 pt-20 lg:px-8 pb-24 lg:pb-28'
    )
  }
})

test('scrolling pages keep exactly the orb\'s reach free under their last row', () => {
  const { ANCHOR_BOTTOM_REM, ORB_SIZE, ORB_AIR } = placement
  const reach = (anchor) => ANCHOR_BOTTOM_REM[anchor] + (ORB_SIZE + ORB_AIR) / 16
  const cases = [
    [{ available: true }, 'corner'],
    [{ available: true, collapsed: true }, 'corner'],
    [{ available: true, phone: true }, 'above-nav-button'],
    [{ available: true, dock: true }, 'above-dock'],
    [{ available: true, dock: true, phone: true }, 'above-dock'],
  ]
  for (const [options, anchor] of cases) {
    const classes = renderMain('/admin/leads', options).split(' ')
    const paddings = classes.filter((name) => /(^|:)pb-/.test(name))
    // One bottom padding, at every screen size, equal to the orb's reach.
    assert.deepEqual(paddings, [`pb-[${reach(anchor)}rem]`], JSON.stringify(options))
  }
})

test('pages sized to the viewport get no extra padding; the orb moves instead', () => {
  assert.equal(
    renderMain('/admin/tickets', { available: true }),
    renderMain('/admin/tickets', { available: false })
  )
  assert.equal(
    renderMain('/admin/tickets', { available: true, dock: true }),
    renderMain('/admin/tickets', { available: false, dock: true })
  )
  assert.equal(
    renderMain('/admin/tickets', { available: true, phone: true }),
    renderMain('/admin/tickets', { available: false, phone: true })
  )
})

// ----------------------------------------------------------- corner registry

test('pages register and release the elements that share the corner', () => {
  // Enough of React for a hook that only uses a ref and a stable callback.
  const slots = []
  let cursor = 0
  const react = {
    useRef: (initial) => (slots[cursor++] ??= { current: initial }),
    useCallback: (fn) => (slots[cursor++] ??= fn),
  }
  const corner = createLoader({ react })('src/hooks/use-assistant-corner.ts')

  let changes = 0
  const unsubscribe = corner.subscribeCornerRegions(() => {
    changes += 1
  })

  const rowRef = corner.useKeepOrbAbove()
  const areaRef = corner.useOrbClearance()
  const threadRef = corner.useOrbClearance('end')
  const row = { name: 'row' }
  const area = { name: 'area' }
  const thread = { name: 'thread' }
  const replacement = { name: 'replacement' }

  // A list or panel rests at its top; a message thread rests at its end.
  threadRef(thread)
  assert.equal(corner.getCornerRegions().get(thread), 'thread')
  threadRef(null)
  assert.equal(corner.getCornerRegions().size, 0)
  changes = 0

  rowRef(row)
  areaRef(area)
  assert.equal(corner.getCornerRegions().get(row), 'row')
  assert.equal(corner.getCornerRegions().get(area), 'scroll-area')
  assert.equal(changes, 2)

  // The same element again is not a change.
  rowRef(row)
  assert.equal(changes, 2)

  // A new element takes the old one's place.
  rowRef(replacement)
  assert.equal(corner.getCornerRegions().has(row), false)
  assert.equal(corner.getCornerRegions().get(replacement), 'row')
  assert.equal(changes, 3)

  // Unmounting releases it.
  rowRef(null)
  areaRef(null)
  assert.equal(corner.getCornerRegions().size, 0)
  assert.equal(changes, 5)

  unsubscribe()
  areaRef(area)
  assert.equal(changes, 5)
  areaRef(null)

  assert.equal(corner.ORB_CLEARANCE, 'var(--assistant-clearance, 0px)')
})

// --------------------------------------------------------------------- store

test('closing the panel or leaving the Voice tab stops listening', () => {
  const { useAssistantStore } = createLoader()('src/store/assistant.ts')
  const state = () => useAssistantStore.getState()

  assert.equal(state().open, false)
  assert.equal(state().tab, 'chat')

  state().setOpen(true)
  state().setTab('voice')
  state().setListening(true)
  assert.equal(state().listening, true)

  state().setTab('chat')
  assert.equal(state().listening, false)

  state().setTab('voice')
  state().setListening(true)
  state().setOpen(false)
  assert.equal(state().listening, false)
  // The tab is remembered for the next time the panel opens.
  assert.equal(state().tab, 'voice')

  state().toggle()
  assert.equal(state().open, true)
  state().setListening(true)
  state().toggle()
  assert.deepEqual([state().open, state().listening], [false, false])
})

test('messages keep their order and get distinct ids', () => {
  const { useAssistantStore } = createLoader()('src/store/assistant.ts')
  const { addMessage } = useAssistantStore.getState()
  const first = addMessage({ role: 'user', text: 'Turn on compact mode', via: 'text' })
  const second = addMessage({ role: 'assistant', text: 'Done.', via: 'text' })
  assert.notEqual(first, second)
  assert.deepEqual(
    useAssistantStore.getState().messages.map(({ id, role, via }) => [id, role, via]),
    [
      [first, 'user', 'text'],
      [second, 'assistant', 'text'],
    ]
  )
})

test('a command is posted to the engine, trimmed, and answered even with the panel closed', async () => {
  const requests = []
  const applied = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) })
    return {
      ok: true,
      json: async () => ({
        reply: 'Compact mode is on.',
        effects: [{ type: 'preference', key: 'compact_mode', value: 'true' }],
        actions: [],
        toolboxes: ['general'],
      }),
    }
  }
  try {
    const load = createLoader({
      '@/components/assistant/client-effects': {
        applyClientEffects: (effects) => applied.push(effects),
      },
    })
    const { useAssistantStore } = load('src/store/assistant.ts')
    const { sendAssistantMessage } = load('src/hooks/use-assistant.ts')
    const state = () => useAssistantStore.getState()

    await sendAssistantMessage('   ')
    assert.equal(state().messages.length, 0)
    assert.equal(requests.length, 0)

    const pending = sendAssistantMessage('  create a lead with the name sarah  ', 'voice')
    assert.equal(state().thinking, true)
    assert.deepEqual(
      state().messages.map(({ role, text, via }) => [role, text, via]),
      [['user', 'create a lead with the name sarah', 'voice']]
    )

    // A second command while the first is pending is ignored.
    await sendAssistantMessage('turn on compact mode')
    assert.equal(state().messages.length, 1)

    // Closing the panel does not lose the reply.
    state().setOpen(false)
    await pending

    assert.equal(state().thinking, false)
    assert.equal(state().messages.length, 2)
    assert.equal(state().messages[1].role, 'assistant')
    assert.equal(state().messages[1].text, 'Compact mode is on.')

    // The engine received the thread, the browser context and its open
    // toolboxes (section 5.3).
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, '/api/assistant/chat')
    assert.deepEqual(requests[0].body.messages, [
      { role: 'user', parts: 'create a lead with the name sarah' },
    ])
    assert.equal(typeof requests[0].body.timezone, 'string')
    assert.equal(typeof requests[0].body.pathname, 'string')
    assert.deepEqual(requests[0].body.toolboxes, [])
    assert.deepEqual(applied, [[{ type: 'preference', key: 'compact_mode', value: 'true' }]])
    assert.deepEqual(state().toolboxes, ['general'])
  } finally {
    globalThis.fetch = originalFetch
  }
})
