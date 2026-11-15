/**
 * Behaviour tests for the dashboard's progressive top blur
 * (src/components/ui/gradual-blur.tsx).
 *
 * These run against the real module in a jsdom "browser". The interesting
 * parts are timing-dependent (the reveal is tweened with requestAnimationFrame),
 * so the test installs a controllable clock and steps frames by hand rather
 * than sleeping — the assertions are about the shape of the ramp, not wall
 * time.
 */

const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')
const { JSDOM } = require('jsdom')
const React = require('react')
const { createRoot } = require('react-dom/client')
const { act } = require('react')

const root = resolve(__dirname, '..')
const sourcePath = resolve(root, 'src/components/ui/gradual-blur.tsx')

// --- a controllable clock ---------------------------------------------------
let now = 0
let frameQueue = []
let nextFrameId = 1
const pendingTimers = []

function installClock(window) {
  now = 0
  frameQueue = []
  nextFrameId = 1
  // The component times its tween with performance.now(), which resolves to
  // the Node global inside jsdom — pin both to the controllable clock.
  window.performance.now = () => now
  performance.now = () => now
  window.requestAnimationFrame = (cb) => {
    const id = nextFrameId++
    frameQueue.push({ id, cb })
    return id
  }
  window.cancelAnimationFrame = (id) => {
    frameQueue = frameQueue.filter((frame) => frame.id !== id)
  }
}

/**
 * Advance `ms` in `step`-sized frames, flushing React between each.
 *
 * Timestamps come from the clock itself rather than from the loop variable —
 * the component reads `performance.now()` for its own start time, and frames
 * that reported a different `now` than the clock would make the tween finish
 * instantly on frame one.
 */
function advance(ms, step = 16) {
  const end = now + ms
  while (now < end) {
    now = Math.min(now + step, end)
    const stamp = now
    const due = frameQueue
    frameQueue = []
    act(() => {
      for (const frame of due) frame.cb(stamp)
    })
  }
  act(() => {})
}

async function settle() {
  // Let promise callbacks (matchMedia listeners etc.) run.
  await Promise.resolve()
  await new Promise((done) => setImmediate(done))
}

// --- module loading ---------------------------------------------------------
function loadComponent() {
  const source = readFileSync(sourcePath, 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', js)((name) => {
    if (name === './gradual-blur.css') return {}
    return require(name)
  }, mod, mod.exports)
  return mod.exports
}

let dom
let window
let document
let container
let reactRoot
let GradualBlur

before(async () => {
  dom = new JSDOM('<!doctype html><html><body><main id="scroller"></main></body></html>', {
    pretendToBeVisual: false,
    url: 'https://example.test/',
  })
  window = dom.window
  document = window.document

  global.window = window
  global.document = document
  global.HTMLElement = window.HTMLElement
  global.Element = window.Element
  global.Node = window.Node
  global.navigator = window.navigator
  global.getComputedStyle = window.getComputedStyle.bind(window)
  global.IS_REACT_ACT_ENVIRONMENT = true

  installClock(window)
  // The component calls rAF/cAF as bare globals, so the controllable clock has
  // to exist on both the jsdom window and the Node global scope.
  global.requestAnimationFrame = window.requestAnimationFrame
  global.cancelAnimationFrame = window.cancelAnimationFrame
  window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() { return false },
  })

  container = document.createElement('div')
  document.body.appendChild(container)

  GradualBlur = loadComponent().default
  reactRoot = createRoot(container)
})

after(() => {
  act(() => reactRoot.unmount())
  dom.window.close()
  for (const timer of pendingTimers) clearTimeout(timer)
  delete global.window
  delete global.document
  delete global.IS_REACT_ACT_ENVIRONMENT
  delete global.requestAnimationFrame
  delete global.cancelAnimationFrame
})

/** Fresh root per mount, so refs and state never leak between assertions. */
function mount(props) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  act(() => {
    root.render(React.createElement(GradualBlur, props))
  })
  const node = host.querySelector('.gradual-blur')
  node.__root = root
  node.__host = host
  return node
}

function unmount(node) {
  act(() => node.__root.unmount())
  node.__host.remove()
}

function readReveal(node) {
  const raw = node.style.getPropertyValue('--gradual-blur-reveal')
  return raw === '' ? 1 : Number(raw)
}

test('every layer ramps blur across its own gradient mask', () => {
  const node = mount({ position: 'top', target: 'page', layers: 5, strength: 1.6 })
  const layers = Array.from(node.children)
  assert.equal(layers.length, 5)

  // jsdom normalises `#000` to `rgb(0, 0, 0)` in the serialised mask.
  const OPAQUE = /,\s*(?:#000|rgb\(0,\s*0,\s*0\))\s+([\d.]+)%/
  const masks = layers.map((layer) => layer.style.maskImage || layer.style.getPropertyValue('mask-image'))
  masks.forEach((mask, index) => {
    assert.match(mask, /^linear-gradient\(to top, transparent [\d.]+%/)
    assert.match(mask, OPAQUE)
    // Each mask is a distinct slice of the ramp — a stacked, continuous ramp
    // rather than one repeated blur.
    if (index > 0) assert.notEqual(mask, masks[index - 1])
  })

  // Each layer's opaque stop is the next layer's clear stop, so the ramp is
  // continuous: no seam, no gap, no doubling.
  const from = (mask) => Number(mask.match(/transparent ([\d.]+)%/)[1])
  const to = (mask) => Number(mask.match(OPAQUE)[1])
  for (let i = 1; i < masks.length; i++) {
    assert.equal(from(masks[i]), to(masks[i - 1]))
  }
  assert.equal(from(masks[0]), 0)
  assert.equal(to(masks[masks.length - 1]), 100)
})

test('the reveal starts hidden and grows smoothly instead of snapping', async () => {
  const node = mount({
    position: 'top',
    target: 'page',
    scrollReveal: true,
    revealDistance: 56,
    revealDuration: 380,
  })
  await settle()

  // Nothing scrolled: fully hidden.
  assert.equal(readReveal(node), 0)

  // Scroll 28px of a 56px ramp — the target is 0.5.
  window.scrollY = 28
  act(() => {
    window.dispatchEvent(new window.Event('scroll'))
  })
  await settle()

  // The tween must be part-way, not at the target and not still at zero.
  advance(160)
  const midway = readReveal(node)
  assert.ok(midway > 0.01, `expected the blur to have started revealing, got ${midway}`)
  assert.ok(midway < 0.5, `expected the reveal to still be easing toward the target, got ${midway}`)

  // After the duration it lands exactly on the scroll fraction.
  advance(400)
  assert.equal(readReveal(node), 0.5)

  // More scroll reaches full strength (clamped, never past 1).
  window.scrollY = 400
  act(() => {
    window.dispatchEvent(new window.Event('scroll'))
  })
  advance(400)
  assert.equal(readReveal(node), 1)

  // Scrolling back up reverses it the same way.
  window.scrollY = 0
  act(() => {
    window.dispatchEvent(new window.Event('scroll'))
  })
  advance(400)
  assert.equal(readReveal(node), 0)
})

test('a controlled reveal wins over scroll driving, animates when asked, and applies at once when not', () => {
  const off = mount({ position: 'top', target: 'page', scrollReveal: true, reveal: 0 })
  assert.equal(readReveal(off), 0)
  unmount(off)

  // Static values written by a parent (e.g. a scroll listener elsewhere) are
  // applied immediately: the parent owns the animation in that case.
  const on = mount({ position: 'top', target: 'page', scrollReveal: true, reveal: 1, revealDuration: 0 })
  assert.equal(readReveal(on), 1)
  unmount(on)

  // With a duration the same change is tweened: it does not jump to 1.
  const animating = mount({ position: 'top', target: 'page', scrollReveal: true, reveal: 1, revealDuration: 380 })
  assert.equal(readReveal(animating), 0, 'controlled changes animate from the current value')
  advance(160)
  const midway = readReveal(animating)
  assert.ok(midway > 0, `expected the tween to be under way, got ${midway}`)
  assert.ok(midway < 1, `expected the tween to still be easing, got ${midway}`)
  advance(400)
  assert.equal(readReveal(animating), 1)
  unmount(animating)
})

test('without scrollReveal or autoHide the blur is simply on', () => {
  const node = mount({ position: 'top', target: 'page' })
  assert.equal(readReveal(node), 1)
})

test('autoHide ramps with scroll instead of popping on at a threshold', async () => {
  const node = mount({ position: 'top', target: 'page', autoHide: true, revealDistance: 40 })
  await settle()
  assert.equal(readReveal(node), 0)

  window.scrollY = 10
  act(() => {
    window.dispatchEvent(new window.Event('scroll'))
  })
  await settle()

  // Partway through the tween the blur is partway on — it did not pop to the
  // target the moment the threshold was crossed.
  advance(60)
  const midway = readReveal(node)
  assert.ok(midway > 0 && midway < 0.25, `expected a partial reveal, got ${midway}`)

  // A quarter of the way in, the settled blur is quarter strength.
  advance(400)
  assert.equal(readReveal(node), 0.25)
})

test('blur radii are driven by the reveal and hover variables, so scrolling needs no re-render', () => {
  const node = mount({ position: 'top', target: 'page', layers: 3, strength: 2 })
  const layers = Array.from(node.children)
  for (const layer of layers) {
    const filter = layer.style.backdropFilter || layer.style.getPropertyValue('backdrop-filter')
    assert.match(
      filter,
      /blur\(calc\([\d.]+px \* var\(--gradual-blur-reveal, 1\) \* var\(--gradual-blur-hover, 1\)\)\)/
    )
  }
})

test('hovering the edge softens the whole ramp, and leaving restores it', async () => {
  const node = mount({
    position: 'top',
    target: 'page',
    layers: 3,
    strength: 2,
    tint: 'hsl(0 0% 4% / 0.3)',
    hoverIntensity: 0.4,
  })
  await settle()

  // At rest the factor is unset, i.e. the CSS fallback of 1 (full strength).
  assert.equal(node.style.getPropertyValue('--gradual-blur-hover'), '')

  // The edge is fixed to the top of the viewport; bind its box so the pointer
  // maths has something real to test against.
  node.getBoundingClientRect = () => ({ left: 0, right: 800, top: 0, bottom: 88, width: 800, height: 88, x: 0, y: 0 })

  // Pointer inside the edge.
  act(() => {
    window.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 400, clientY: 40 }))
  })
  advance(32)
  assert.equal(node.style.getPropertyValue('--gradual-blur-hover'), '0.4')

  // Moving within the edge must not thrash the property.
  act(() => {
    window.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 500, clientY: 60 }))
  })
  advance(32)
  assert.equal(node.style.getPropertyValue('--gradual-blur-hover'), '0.4')

  // Pointer outside the edge restores full strength.
  act(() => {
    window.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 400, clientY: 400 }))
  })
  advance(32)
  assert.equal(node.style.getPropertyValue('--gradual-blur-hover'), '1')
})

test('hoverIntensity of 1 (the default) attaches no pointer work at all', async () => {
  const node = mount({ position: 'top', target: 'page', layers: 2 })
  await settle()
  node.getBoundingClientRect = () => ({ left: 0, right: 800, top: 0, bottom: 88, width: 800, height: 88, x: 0, y: 0 })

  act(() => {
    window.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 400, clientY: 40 }))
  })
  advance(32)
  // Nothing to set: the feature is off, so the CSS fallback stays in charge.
  assert.equal(node.style.getPropertyValue('--gradual-blur-hover'), '')
})

test('the tint wash only exists when a tint colour is given', () => {
  const plain = mount({ position: 'top', target: 'page', layers: 2 })
  assert.equal(plain.children.length, 2)

  const tinted = mount({ position: 'top', target: 'page', layers: 2, tint: 'hsl(0 0% 4% / 0.3)' })
  assert.equal(tinted.children.length, 3)
  const wash = tinted.children[2]
  assert.match(wash.style.opacity, /--gradual-blur-reveal/)
})

test('with no tint the stack is pure blur — no colour is painted or boosted', () => {
  // The page edge used to carry a translucent tint and, before that, a
  // saturation boost. Both are colour the blur invented rather than blurred;
  // in light mode they read as a haze over the page. Keeping saturation at its
  // neutral default means no saturate() is emitted at all.
  const plain = mount({ position: 'top', target: 'page', layers: 3, strength: 1.5, saturation: 1 })
  for (const layer of Array.from(plain.children)) {
    const filter = layer.style.backdropFilter || layer.style.getPropertyValue('backdrop-filter')
    assert.ok(filter.includes('blur('), 'each layer should blur')
    assert.ok(!filter.includes('saturate('), `neutral saturation must emit no saturate(), got ${filter}`)
  }

  const transparent = mount({ position: 'top', target: 'page', layers: 3, tint: 'transparent' })
  assert.equal(transparent.children.length, 3, 'tint="transparent" must not add a wash layer')

  // A real tint still works, for callers that want one.
  const tinted = mount({ position: 'top', target: 'page', layers: 3, tint: 'rgba(0,0,0,0.2)' })
  assert.equal(tinted.children.length, 4, 'an actual tint should add the wash layer')
})
