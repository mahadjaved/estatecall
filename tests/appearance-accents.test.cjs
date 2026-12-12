const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')

const root = resolve(__dirname, '..')

function load(file, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', outputText)((name) => imports[name], mod, mod.exports)
  return mod.exports
}

const themes = load('src/lib/themes.ts')
const { AccentBootScript } = load('src/components/accent-boot-script.tsx', {
  '@/lib/themes': themes,
  'react/jsx-runtime': { jsx: (_type, props) => props },
})

function makeDocument() {
  const styles = new Map()
  const classes = new Set()
  const attributes = new Map()
  const document = {
    documentElement: {
      style: { setProperty: styles.set.bind(styles), removeProperty: styles.delete.bind(styles) },
      classList: { add: classes.add.bind(classes), remove: classes.delete.bind(classes) },
      setAttribute: attributes.set.bind(attributes),
    },
  }
  return { document, styles, classes, attributes }
}

test('saved preset IDs and legacy hex values resolve to the expected colors', () => {
  const expected = { green: '#15bd0f', blue: '#0f69bd', purple: '#771cbd', yellow: '#d1c000', red: '#d10000' }
  for (const [id, hex] of Object.entries(expected)) {
    assert.deepEqual(themes.parseAccent(id), { kind: 'preset', id, hex })
    assert.deepEqual(themes.parseAccent('custom:' + hex), { kind: 'preset', id, hex })
  }
  assert.deepEqual(themes.parseAccent('custom:#cc1133'), { kind: 'custom', hex: '#cc1133' })
  assert.deepEqual(themes.parseAccent('monochrome'), { kind: 'monochrome' })
})

test('the boot script and hydrated accent set the same color tokens', () => {
  const bootScript = AccentBootScript().dangerouslySetInnerHTML.__html
  for (const raw of [...themes.ACCENT_PRESETS.map(({ id }) => id), 'custom:#cc1133', 'custom:#bcbcbc', 'monochrome', 'violet']) {
    const firstPaint = makeDocument()
    runInNewContext(bootScript, { document: firstPaint.document, localStorage: { getItem: (key) => key === themes.ACCENT_STORAGE_KEY ? raw : null } })

    const hydrated = makeDocument()
    global.document = hydrated.document
    try {
      themes.applyAccentToDocument(themes.parseAccent(raw))
    } finally {
      delete global.document
    }
    assert.deepEqual(firstPaint.styles, hydrated.styles, raw)
    assert.deepEqual(firstPaint.classes, hydrated.classes, raw)
    if (!firstPaint.classes.has('monochrome')) {
      assert.match(firstPaint.styles.get('--primary'), /^var\(--estatecall-mode-primary,/)
    }
  }
  const css = readFileSync(resolve(root, 'src/styles/globals.css'), 'utf8')
  assert.match(css, /\.dark\s*\{\s*--estatecall-mode-primary:\s*var\(--estatecall-dark-primary\)/)
})

function hslToHex(token) {
  const [hue, saturation, lightness] = token.split(' ').map(parseFloat)
  const light = lightness / 100
  const amplitude = saturation / 100 * Math.min(light, 1 - light)
  const channel = (offset) => {
    const h = (offset + hue / 30) % 12
    return Math.round(255 * (light - amplitude * Math.max(-1, Math.min(h - 3, 9 - h, 1))))
      .toString(16).padStart(2, '0')
  }
  return '#' + channel(0) + channel(8) + channel(4)
}

function contrast(a, b) {
  const colors = [a, b].map(themes.relativeLuminance)
  return (Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05)
}

test('the preset accent text and button labels meet WCAG AA contrast in both modes', () => {
  for (const preset of themes.ACCENT_PRESETS) {
    const tokens = themes.deriveAccentTokens(preset.hex)
    for (const [mode, surface] of [['light', '#f2f3f4'], ['dark', '#242424']]) {
      const primary = hslToHex(tokens[mode].primary)
      const foreground = hslToHex(tokens[mode].foreground)
      assert.ok(contrast(primary, surface) >= 4.5, preset.id + ' accent on ' + mode)
      assert.ok(contrast(primary, foreground) >= 4.5, preset.id + ' button in ' + mode)
    }
  }
})
