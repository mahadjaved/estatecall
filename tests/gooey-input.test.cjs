const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const source = readFileSync('src/components/ui/gooey-input.tsx', 'utf8')
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText
const mod = { exports: {} }
new Function('require', 'module', 'exports', js)(require, mod, mod.exports)
const { GooeyInput } = mod.exports

function render(open) {
  return renderToStaticMarkup(React.createElement(GooeyInput, {
    open,
    value: 'listing',
    onOpen() {},
    onValueChange() {},
    onKeyDown() {},
    inputRef: React.createRef(),
    listId: 'search-results',
    activeId: 'search-option-0',
  }))
}

test('collapsed search offers an accessible trigger with legible ink', () => {
  const html = render(false)
  assert.match(html, /aria-label="Open global search"/)
  assert.doesNotMatch(html, /role="combobox"/)
  // The resting label used to be --muted-foreground, which fell below AA on
  // the translucent bar; it now takes the search field's own ink token.
  assert.match(html, /glass-input-ink/)
  assert.doesNotMatch(html, /text-muted-foreground/)
})

test('expanded search connects the input to its suggestions', () => {
  const html = render(true)
  assert.match(html, /role="combobox"/)
  assert.match(html, /aria-controls="search-results"/)
  assert.match(html, /aria-activedescendant="search-option-0"/)
  assert.match(html, /value="listing"/)
  assert.match(html, /glass-input-ink/)
})

test('the gooey SVG filter is gone and the surface comes from tokens', () => {
  const html = render(true)
  // The threshold filter that needed a half-alpha tint was removed; keeping a
  // test for it would pin dead markup in place.
  assert.doesNotMatch(html, /feGaussianBlur|feColorMatrix/)
  assert.doesNotMatch(html, /goo-tint/)
  // The fill and blur both resolve through the theme tokens so the field
  // tracks every theme instead of hard-coding a colour here.
  assert.match(html, /--glass-input-surface/)
  assert.match(html, /--glass-backdrop/)
})
