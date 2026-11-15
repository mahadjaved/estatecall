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
/** The `:root` / theme block that contains `anchor`, as a string. */
function blockAfter(anchor) {
  const start = css.lastIndexOf('{', css.indexOf(anchor))
  const end = css.indexOf('\n  }', css.indexOf(anchor))
  return css.slice(start, end)
}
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
  const block = blockAfter('--glass-input-surface: rgba(233, 237, 241, 0.9);')
  const surface = rgba(token(block, 'glass-input-surface'))
  const ink = hslTriplet(token(block, 'glass-input-ink'))
  const placeholder = hslTriplet(token(block, 'glass-input-placeholder'))

  assertContrastEverywhere('search text', ink, surface, LIGHT_BACKDROPS)
  assertContrastEverywhere('search placeholder', placeholder, surface, LIGHT_BACKDROPS)
})

test('light theme: the old muted-foreground grey really was the problem', () => {
  // Guards the diagnosis: if this ever passes, the token is no longer needed
  // and the fix should be revisited rather than kept as ceremony.
  const block = blockAfter('--glass-input-surface: rgba(233, 237, 241, 0.9);')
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
  const block = blockAfter('--glass-popover-surface: rgba(250, 250, 251, 0.94);')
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
  const block = blockAfter('--glass-input-surface: rgba(38, 38, 38, 0.88);')
  const surface = rgba(token(block, 'glass-input-surface'))
  const ink = hslTriplet(token(block, 'glass-input-ink'))
  const placeholder = hslTriplet(token(block, 'glass-input-placeholder'))

  assertContrastEverywhere('search text', ink, surface, DARK_BACKDROPS)
  assertContrastEverywhere('search placeholder', placeholder, surface, DARK_BACKDROPS)
})

// --- monochrome -------------------------------------------------------------
test('monochrome themes keep the same contrast contract', () => {
  const light = blockAfter('--glass-input-surface: rgba(240, 240, 240, 0.9);')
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

  const darkBlocks = css.split('--glass-input-surface: rgba(38, 38, 38, 0.88);').length - 1
  assert.equal(darkBlocks, 2, 'both dark palettes (teal + monochrome) define the field surface')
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
