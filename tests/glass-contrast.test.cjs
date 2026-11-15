/**
 * Contrast contract for the dashboard's floating header chrome.
 *
 * These are not pixel tests: they compute WCAG relative luminance for the
 * composed colours the browser actually paints, because every surface here is
 * translucent and the text sits over whatever scrolls behind it. That is
 * exactly the case that regressed — the search field's grey was measured
 * against a solid card, but it renders over the page and over charts.
 *
 * The tokens are read out of globals.css itself, so a future palette edit that
 * drops contrast fails here rather than shipping.
 */

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

const css = readFileSync(resolve(__dirname, '..', 'src/styles/globals.css'), 'utf8')

// --- colour maths -----------------------------------------------------------
const channel = (c) => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}
const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
/** Paint `fg` at `alpha` over `bg`, i.e. what the eye receives. */
const composite = (fg, alpha, bg) => fg.map((c, i) => alpha * c + (1 - alpha) * bg[i])
const hslToRgb = (h, s, l) => {
  s /= 100
  l /= 100
  const k = (n) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

// --- token reading ----------------------------------------------------------
/**
 * The declaration block of a theme, by selector. Themes are matched by their
 * selector rather than by a token value so palette tuning never breaks the
 * test — only a missing or unreadable token does.
 *
 * `occurrence` picks among selectors that repeat (light/dark and their
 * monochrome counterparts share `--glass-*` names).
 */
/**
 * Bodies of every rule whose selector starts with `selector`, in file order.
 * Matches the selector at the start of a line so `:root` does not also match
 * `.foo:root`, and so comma-joined theme selectors are handled by the
 * `startingWith` variant below.
 */
function ruleBodies(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^\\s*${escaped}\\s*\\{([^}]*)\\}`, 'gm')
  return [...css.matchAll(pattern)].map((m) => m[1])
}

function themeBlock(selector, occurrence = 0) {
  const bodies = ruleBodies(selector)
  assert.ok(bodies.length > occurrence, `theme block ${selector} [${occurrence}] should exist`)
  return bodies[occurrence]
}

/**
 * Nth block whose selector *contains* `fragment`. Used for the monochrome-dark
 * theme, whose selector is a three-way comma list that may be preceded by a
 * comment on the same line.
 */
function themeBlockContaining(fragment, occurrence = 0) {
  const pattern = /([^{}]+)\{([^}]*)\}/g
  const matches = []
  for (const m of css.matchAll(pattern)) {
    const selector = m[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim()
    if (selector.includes(fragment)) matches.push(m[2])
  }
  assert.ok(matches.length > occurrence, `theme block containing "${fragment}" should exist`)
  return matches[occurrence]
}

const LIGHT = themeBlock(':root', 1)   // [0] is the font root; [1] the palette
const DARK = themeBlock('.dark', 0)
const MONO = themeBlock('.monochrome', 0)
const MONO_DARK = themeBlockContaining('.monochrome-dark')

function token(block, name) {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`))
  assert.ok(match, `--${name} should be defined`)
  return match[1].trim()
}
function rgba(value) {
  const match = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/)
  assert.ok(match, `expected an rgb colour, got ${value}`)
  return { rgb: [Number(match[1]), Number(match[2]), Number(match[3])], alpha: match[4] === undefined ? 1 : Number(match[4]) }
}
function hslTriplet(value) {
  const match = value.match(/([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/)
  assert.ok(match, `expected an hsl triplet, got ${value}`)
  return hslToRgb(Number(match[1]), Number(match[2]), Number(match[3]))
}
function hslColor(value) {
  // e.g. hsl(0 0% 4% / 0.3)
  const match = value.match(/hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/)
  assert.ok(match, `expected an hsl colour, got ${value}`)
  return hslToRgb(Number(match[1]), Number(match[2]), Number(match[3]))
}

/**
 * Backdrops the header floats over. The list is deliberately the worst case in
 * each theme: a white card, the page, and the near-black chart panel the
 * dashboard draws, plus a light photo (listing thumbnails) for dark mode, where
 * a pale surface behind dark glass is the hardest case.
 */
const LIGHT_BACKDROPS = {
  'white card': [255, 255, 255],
  page: [248, 250, 252],
  'dark chart panel': [11, 18, 32],
  'photo (light)': [235, 232, 225],
}
const DARK_BACKDROPS = {
  page: [10, 10, 10],
  'raised card': [17, 17, 17],
  'photo (light)': [235, 232, 225],
}

/** 4.5:1 is the AA floor for the search field's 14px text and 12px metadata. */
const AA = 4.5

function assertContrastEverywhere(label, ink, surface, backdrops) {
  for (const [name, backdrop] of Object.entries(backdrops)) {
    const composed = composite(surface.rgb, surface.alpha, backdrop)
    const ratio = contrast(ink, composed)
    assert.ok(
      ratio >= AA,
      `${label} over ${name} is ${ratio.toFixed(2)}:1, below the ${AA}:1 floor`
    )
  }
}

// --- light theme ------------------------------------------------------------
test('light theme: search field text clears AA over every backdrop it floats on', () => {
  const block = LIGHT
  const surface = rgba(token(block, 'glass-input-surface'))
  const ink = hslTriplet(token(block, 'glass-input-ink'))
  const placeholder = hslTriplet(token(block, 'glass-input-placeholder'))

  assertContrastEverywhere('search text', ink, surface, LIGHT_BACKDROPS)
  assertContrastEverywhere('search placeholder', placeholder, surface, LIGHT_BACKDROPS)
})

test('light theme: the old muted-foreground grey really was the problem', () => {
  // Guards the diagnosis: if this ever passes, the token is no longer needed
  // and the fix should be revisited rather than kept as ceremony.
  const block = LIGHT
  const surface = rgba(token(block, 'glass-input-surface'))
  const composed = composite(surface.rgb, surface.alpha, LIGHT_BACKDROPS['dark chart panel'])
  const mutedValue = css.match(/--muted-foreground:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/)
  const muted = hslToRgb(Number(mutedValue[1]), Number(mutedValue[2]), Number(mutedValue[3]))

  assert.ok(
    contrast(muted, composed) < AA,
    'muted-foreground is expected to still fall below AA on the search bar; if it no longer does, simplify the tokens'
  )
})

test('light theme: popover panels keep body copy readable', () => {
  const block = LIGHT
  const surface = rgba(token(block, 'glass-popover-surface'))
  // --muted-foreground is what the suggestion rows and descriptions use.
  const muted = hslToRgb(220, 8, 46)
  for (const [name, backdrop] of Object.entries(LIGHT_BACKDROPS)) {
    const composed = composite(surface.rgb, surface.alpha, backdrop)
    const ratio = contrast(muted, composed)
    // Panels are denser than chips, so body grey should reach AA on the
    // surfaces a dropdown can realistically overlap (its own page and cards).
    if (name === 'dark chart panel') continue
    assert.ok(ratio >= AA, `popover body copy over ${name} is ${ratio.toFixed(2)}:1`)
  }
})

// --- dark theme -------------------------------------------------------------
test('dark theme: search field text clears AA over every backdrop it floats on', () => {
  const block = DARK
  const surface = rgba(token(block, 'glass-input-surface'))
  const ink = hslTriplet(token(block, 'glass-input-ink'))
  const placeholder = hslTriplet(token(block, 'glass-input-placeholder'))

  assertContrastEverywhere('search text', ink, surface, DARK_BACKDROPS)
  assertContrastEverywhere('search placeholder', placeholder, surface, DARK_BACKDROPS)
})

// --- monochrome -------------------------------------------------------------
test('monochrome themes keep the same contrast contract', () => {
  const light = MONO
  assertContrastEverywhere(
    'monochrome search text',
    hslTriplet(token(light, 'glass-input-ink')),
    rgba(token(light, 'glass-input-surface')),
    LIGHT_BACKDROPS
  )
  assertContrastEverywhere(
    'monochrome search placeholder',
    hslTriplet(token(light, 'glass-input-placeholder')),
    rgba(token(light, 'glass-input-surface')),
    LIGHT_BACKDROPS
  )

  assertContrastEverywhere(
    'monochrome-dark search text',
    hslTriplet(token(MONO_DARK, 'glass-input-ink')),
    rgba(token(MONO_DARK, 'glass-input-surface')),
    DARK_BACKDROPS
  )
  assertContrastEverywhere(
    'monochrome-dark search placeholder',
    hslTriplet(token(MONO_DARK, 'glass-input-placeholder')),
    rgba(token(MONO_DARK, 'glass-input-surface')),
    DARK_BACKDROPS
  )
})

// --- page-edge blur ---------------------------------------------------------
test('the page-edge blur is theme-aware and keeps its tint subtle', () => {
  const tints = [...css.matchAll(/--scroll-blur-tint:\s*([^;]+);/g)].map((m) => m[1].trim())
  assert.equal(tints.length, 4, 'one tint per theme so the ramp never washes the page out')

  for (const value of tints) {
    const alpha = Number(value.match(/\/\s*([\d.]+)\s*\)/)[1])
    assert.ok(alpha > 0 && alpha <= 0.35, `edge tint ${value} should stay a wash, not a cover`)
  }

  const reaches = [...css.matchAll(/--scroll-blur-reach:\s*([^;]+);/g)].map((m) => m[1].trim())
  assert.equal(reaches.length, 4)
  for (const value of reaches) assert.match(value, /^\d+(\.\d+)?rem$/)
})

// --- translucency -----------------------------------------------------------
/**
 * The header chrome is meant to be glass: the page has to read through it and
 * the backdrop blur has to have something to do. An earlier fix for the
 * contrast bug made the search field nearly opaque (0.90), which "solved" the
 * number but killed the material — this pins the other half of the contract.
 */
test('the glass stays genuinely translucent in every theme', () => {
  const surfaces = [
    ['light field', LIGHT, 'glass-input-surface'],
    ['light popover', LIGHT, 'glass-popover-surface'],
    ['light chip', LIGHT, 'glass-surface'],
    ['dark field', DARK, 'glass-input-surface'],
    ['dark popover', DARK, 'glass-popover-surface'],
    ['dark chip', DARK, 'glass-surface'],
    ['monochrome field', MONO, 'glass-input-surface'],
    ['monochrome-dark field', MONO_DARK, 'glass-input-surface'],
  ]

  for (const [label, block, name] of surfaces) {
    const { alpha } = rgba(token(block, name))
    assert.ok(alpha > 0, `${label} must not be fully transparent`)
    assert.ok(
      alpha <= 0.88,
      `${label} is ${alpha} opaque — too dense to read as glass; restore transparency and pay for it with the ink tokens`
    )
  }

  // The hover / press states have to stay in the same translucent family, or
  // the control visibly firms up into a solid pill on interaction.
  for (const name of ['glass-surface-hover', 'glass-surface-active']) {
    assert.ok(rgba(token(LIGHT, name)).alpha <= 0.9, `light ${name} should stay translucent`)
  }
})

test('the backdrop blur is actually configured, not a no-op', () => {
  for (const [label, block] of [['light', LIGHT], ['dark', DARK], ['monochrome', MONO]]) {
    const blur = token(block, 'glass-backdrop')
    const radius = Number(blur.match(/blur\(([\d.]+)px\)/)[1])
    assert.ok(radius >= 8, `${label} glass backdrop blur of ${radius}px is too weak to read as glass`)
  }
})
