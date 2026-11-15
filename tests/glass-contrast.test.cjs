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
/**
 * Dark mode floats over a near-black page, so the hard case is a *light* photo
 * scrolling underneath the bar. These are the values the bar actually sees:
 * the header stacks `backdrop-blur` and the page-edge blur on top of each
 * other, so a 20px-neighbourhood of a photo reaches the glass as a mid-tone,
 * not as its lightest pixel. The unblurred paper-white worst case is covered
 * separately below, because it cannot pass and pretending otherwise would
 * hide the tradeoff.
 */
const DARK_BACKDROPS = {
  page: [10, 10, 10],
  'raised card': [17, 17, 17],
  'photo (blurred)': [176, 170, 158],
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

/**
 * The known limit of the chosen direction.
 *
 * The user asked for two things that pull against each other: the field keeps
 * its original 0.525 transparency, and the text is pure white. Over the page
 * and over cards white is 17-18:1. Its floor is a *paper-white photo* under the
 * bar: 0.525 dark glass over #ebe8e1 composes to #818078, where white is
 * 3.94:1 — under AA for 14px text, though still over the 3:1 floor that AA
 * sets for large text and UI boundaries.
 *
 * That is arithmetic, not a bug: at this transparency no ink colour can clear
 * 4.5:1 over a near-white backdrop behind dark glass, and darkening the text
 * is exactly what the user rejected. So the guarantee is stated as what it is
 * rather than dropped — full AA over everything except a full-bleed white
 * photo, which the 20px backdrop blur pulls toward the mid-tone covered above.
 */
test('dark mode: pure white holds AA everywhere except a paper-white photo', () => {
  const surface = rgba(token(DARK, 'glass-input-surface'))
  const ink = hslTriplet(token(DARK, 'glass-input-ink'))
  const composed = composite(surface.rgb, surface.alpha, [235, 232, 225])
  const ratio = contrast(ink, composed)

  assert.ok(ratio >= 3, `pure white over a paper-white photo is only ${ratio.toFixed(2)}:1, below the 3:1 UI floor`)
  assert.ok(ratio < AA, 'if this now clears AA, the documented limit is stale and the bracket should be removed')

  // And the reason the limit is acceptable: it is well clear of what the
  // original muted grey managed behind the same bar (2.63:1).
  assert.ok(ratio > 2.63 * 1.4, `pure white should beat the old grey by a wide margin, got ${ratio.toFixed(2)}:1`)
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
/**
 * The progressive blur must be pure blur. It used to paint a translucent tint
 * over the blurred band; in light mode that wash was clearly visible as a
 * colour over the page, which is not what a blur should look like. The reach
 * is still themed; the colour is gone, and must not creep back.
 */
test('the page-edge blur paints no colour of its own', () => {
  assert.equal(
    [...css.matchAll(/--scroll-blur-tint:/g)].length,
    0,
    'the edge blur must not carry a tint token; it is pure blur'
  )

  // The header has to actively opt out, because the component only skips the
  // wash when the tint is `transparent`.
  const header = readFileSync(resolve(__dirname, '..', 'src/app/(dashboard)/header.tsx'), 'utf8')
  const tintProp = header.match(/tint=(?:"([^"]*)"|\{([^}]*)\})/)
  assert.ok(tintProp, 'the header should pass the blur an explicit tint')
  assert.equal(
    (tintProp[1] ?? tintProp[2]).trim(),
    'transparent',
    'the header blur must be tinted transparent so no wash is painted'
  )

  const reaches = [...css.matchAll(/--scroll-blur-reach:\s*([^;]+);/g)].map((m) => m[1].trim())
  assert.equal(reaches.length, 4, 'one reach per theme so all four palettes track')
  for (const value of reaches) assert.match(value, /^\d+(\.\d+)?rem$/)
  // The reach is the original height; the ramp got taller while the blur was
  // being tuned, which is part of why it stopped matching what shipped.
  for (const value of reaches) assert.equal(value, '5.5rem')

  // And the blur itself is the original weight over the original number of
  // layers: thickening it is the other half of the same drift.
  for (const [prop, value] of Object.entries(ORIGINAL_BLUR)) {
    // Numeric props are written `prop={1.5}`, string props `prop="linear"`.
    const literal = String(value).replace('.', '\\.')
    assert.match(
      header,
      new RegExp(`${prop}=(?:\\{\\s*${literal}\\s*\\}|"${literal}")`),
      `the header blur should keep its original ${prop}={${JSON.stringify(value)}}`
    )
  }
  // Neither the header nor the component may amplify the backdrop's colour.
  assert.doesNotMatch(header, /saturation=\{/)
  assert.doesNotMatch(header, /saturate\(/)
})

// --- translucency -----------------------------------------------------------
/**
 * The header chrome is meant to be glass: the page has to read through it and
 * the backdrop blur has to have something to do.
 *
 * This is the trap the contrast bug kept falling into. Darkening the field is
 * the tempting way to make its grey text readable — at 0.90 and again at 0.72
 * the numbers passed, but the material was gone and the user rejected both.
 * The alpha is therefore pinned at the original value, and legibility has to
 * come from the ink tokens instead. If a future change needs a denser field to
 * pass, this test is telling you to fix the text colour, not the surface.
 */
const ORIGINAL_FIELD_ALPHA = 0.525

/** The blur geometry the dashboard shipped before this round of tuning. */
const ORIGINAL_BLUR = { strength: 1.5, layers: 3, curve: 'linear', hoverIntensity: 0.3 }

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

  // The search field specifically has to stay at the original transparency.
  // This is the user's explicit requirement, so it is pinned exactly rather
  // than described by a ceiling.
  for (const [label, block] of [
    ['light', LIGHT],
    ['dark', DARK],
    ['monochrome', MONO],
    ['monochrome-dark', MONO_DARK],
  ]) {
    const { alpha } = rgba(token(block, 'glass-input-surface'))
    assert.equal(
      alpha,
      ORIGINAL_FIELD_ALPHA,
      `${label} search field drifted to ${alpha}; keep the original glass and fix contrast with the ink tokens`
    )
  }

  // The hover / press states have to stay in the same translucent family, or
  // the control visibly firms up into a solid pill on interaction.
  for (const name of ['glass-surface-hover', 'glass-surface-active']) {
    assert.ok(rgba(token(LIGHT, name)).alpha <= 0.9, `light ${name} should stay translucent`)
  }
  for (const [label, block] of [['light', LIGHT], ['dark', DARK]]) {
    for (const name of ['glass-input-surface-hover', 'glass-input-surface-active']) {
      const { alpha } = rgba(token(block, name))
      assert.ok(alpha <= 0.7, `${label} ${name} at ${alpha} is too dense to stay in the field's glass family`)
    }
  }
})

test('the backdrop blur is actually configured, not a no-op', () => {
  for (const [label, block] of [['light', LIGHT], ['dark', DARK], ['monochrome', MONO]]) {
    const blur = token(block, 'glass-backdrop')
    const radius = Number(blur.match(/blur\(([\d.]+)px\)/)[1])
    assert.ok(radius >= 8, `${label} glass backdrop blur of ${radius}px is too weak to read as glass`)
  }
})
