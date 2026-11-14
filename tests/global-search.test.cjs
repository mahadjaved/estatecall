const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve, dirname } = require('node:path')
const { JSDOM } = require('jsdom')
const ts = require('typescript')
const React = require('react')

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' })
global.window = dom.window
global.document = dom.window.document
global.navigator = dom.window.navigator
global.Node = dom.window.Node
global.HTMLElement = dom.window.HTMLElement
global.IS_REACT_ACT_ENVIRONMENT = true
window.HTMLElement.prototype.scrollIntoView = () => {}
const { createRoot } = require('react-dom/client')
const { act } = React

const rootDir = resolve(__dirname, '..')
const pushed = []
const themes = []
let isOwner = true
let websiteEnabled = true
let permissions = () => true
const stubs = {
  'next/navigation': { useRouter: () => ({ push: (href) => pushed.push(href) }) },
  'next-themes': { useTheme: () => ({ resolvedTheme: 'dark', setTheme: (theme) => themes.push(theme) }) },
  '@/hooks/use-business-access': { useBusinessAccess: () => ({ isOwner, can: permissions }) },
  '@/hooks/use-website-enabled': { useWebsiteEnabled: () => ({ websiteEnabled }) },
  '@/lib/permissions': { permissionForHref: (href) => href.startsWith('/admin/') ? href.split('?')[0] : null },
}
function load(file) {
  const path = resolve(rootDir, file)
  const source = readFileSync(path, 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText
  const mod = { exports: {} }
  function req(name) {
    if (name in stubs) return stubs[name]
    if (name.startsWith('@/') || name.startsWith('.')) {
      const base = name.startsWith('@/') ? resolve(rootDir, 'src', name.slice(2)) : resolve(dirname(path), name)
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`]) {
        try { readFileSync(candidate); return load(candidate) } catch (error) {
          if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error
        }
      }
    }
    return require(name)
  }
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
  return mod.exports
}
const { GlobalSearch } = load('src/components/global-search.tsx')

function mount() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(React.createElement(GlobalSearch)))
  const input = container.querySelector('input')
  return { container, input, unmount: () => { act(() => root.unmount()); container.remove() } }
}
function key(target, key, options = {}) {
  act(() => target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, ...options })))
}
function type(input, value) {
  act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
function focus(input) { act(() => input.focus()) }
function options(container) { return [...container.querySelectorAll('[role="option"]')] }

after(() => dom.window.close())

test('one full-width header input opens pill suggestions without a dialog', () => {
  const view = mount()
  assert.equal(view.container.querySelectorAll('input').length, 1)
  assert.match(view.container.firstElementChild.className, /w-full max-w-\[436px\]/)
  assert.equal(view.input.getAttribute('aria-expanded'), 'false')
  assert.equal(view.container.querySelector('kbd'), null)
  focus(view.input)
  assert.equal(view.input.getAttribute('aria-expanded'), 'true')
  assert.equal(view.container.querySelector('[role="dialog"]'), null)
  assert.ok(options(view.container).length > 0)
  assert.match(options(view.container)[0].className, /rounded-full/)
  assert.ok(view.container.querySelector('.bg-card'))
  view.unmount()
})

test('search, keyboard selection, shortcut, escape and outside dismissal work', () => {
  const view = mount()
  key(window, 'k', { ctrlKey: true })
  assert.equal(document.activeElement, view.input)
  type(view.input, 'viewing')
  assert.ok(options(view.container).length > 1)
  key(view.input, 'ArrowDown')
  const selected = options(view.container)[1]
  assert.equal(selected.getAttribute('aria-selected'), 'true')
  assert.equal(view.input.getAttribute('aria-activedescendant'), selected.id)
  key(view.input, 'Enter')
  assert.equal(pushed.at(-1), '/admin/calendar?action=new')
  assert.equal(view.input.value, '')
  assert.equal(view.input.getAttribute('aria-expanded'), 'false')
  key(window, 'k', { metaKey: true })
  type(view.input, 'nothing matches this')
  assert.match(view.container.textContent, /No results/)
  key(view.input, 'Escape')
  assert.equal(view.container.querySelector('[role="listbox"]'), null)
  focus(view.input)
  act(() => document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true })))
  assert.equal(view.input.getAttribute('aria-expanded'), 'false')
  // Clicking the icon or the edge of the search bar reopens it, even when
  // the input still has focus after an outside click.
  act(() => view.container.querySelector('svg').dispatchEvent(new window.MouseEvent('click', { bubbles: true })))
  assert.equal(view.input.getAttribute('aria-expanded'), 'true')
  key(view.input, 'Tab')
  assert.equal(view.input.getAttribute('aria-expanded'), 'false')
  view.unmount()
})

test('permissions, website setting and theme action remain respected', () => {
  isOwner = false
  websiteEnabled = false
  permissions = (permission) => permission !== '/admin/flows'
  const view = mount()
  focus(view.input)
  type(view.input, 'listing')
  assert.equal(options(view.container).length, 0)
  type(view.input, 'flow')
  assert.equal(options(view.container).length, 0)
  type(view.input, 'invite')
  assert.ok(options(view.container).every((option) => !option.textContent.includes('Invite a Sales Agent')))
  type(view.input, 'toggle dark mode')
  assert.equal(options(view.container).length, 1)
  act(() => options(view.container)[0].click())
  assert.equal(themes.at(-1), 'light')
  assert.equal(view.input.getAttribute('aria-expanded'), 'false')
  view.unmount()
  isOwner = true
  websiteEnabled = true
  permissions = () => true
})
