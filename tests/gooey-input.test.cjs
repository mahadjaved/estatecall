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

test('collapsed search offers an accessible trigger and a gooey filter', () => {
  const html = render(false)
  assert.match(html, /aria-label="Open global search"/)
  assert.match(html, /feGaussianBlur/)
  assert.match(html, /feColorMatrix/)
  assert.doesNotMatch(html, /role="combobox"/)
})

test('expanded search connects the input to its suggestions', () => {
  const html = render(true)
  assert.match(html, /role="combobox"/)
  assert.match(html, /aria-controls="search-results"/)
  assert.match(html, /aria-activedescendant="search-option-0"/)
  assert.match(html, /value="listing"/)
  assert.match(html, /bg-popover/)
})
