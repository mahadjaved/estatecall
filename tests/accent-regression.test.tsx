/**
 * Accent and theme regression.
 *
 * The accent colour is the app's principal styling behaviour: whatever hex
 * the admin picks has to reach `--primary` and `--ring` before the first
 * paint, survive a light/dark switch, and keep working for the monochrome
 * option. The Watermelon components read the same tokens, so a component
 * that hard-codes a colour would quietly break that behaviour — this test
 * guards both halves.
 *
 * Run with:  npm run test:accent
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  ACCENT_STORAGE_KEY,
  DEFAULT_ACCENT_HEX,
  applyAccentToDocument,
  parseAccent,
  deriveAccentTokens,
} from '../src/lib/themes'
import { AccentBootScript } from '../src/components/accent-boot-script'

const root = resolve(__dirname, '..')

/* ----------------------------------------------------------------- boot */

/**
 * The inline script the browser runs before first paint.
 *
 * It is rendered rather than read out of the source, so the test exercises
 * exactly the string that ships.
 */
const BOOT_SCRIPT = (() => {
  const html = renderToStaticMarkup(React.createElement(AccentBootScript))
  const match = /<script>([\s\S]*?)<\/script>/.exec(html)
  assert.ok(match, 'the boot script was not rendered')
  return match[1]
})()

/**
 * Run the boot script against a fresh document.
 *
 * The script is written to be self-contained — it reads `localStorage` and
 * writes to `document.documentElement` — so evaluating it in a jsdom window
 * is exactly what the browser does before first paint.
 */
function runBootScript(storedAccent: string | null, storedTheme?: string) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost/',
    // The boot script has to run in the page's own realm, the way the
    // browser runs the inline <script> before hydration.
    runScripts: 'dangerously',
  })
  if (storedAccent !== null) {
    dom.window.localStorage.setItem(ACCENT_STORAGE_KEY, storedAccent)
  }
  if (storedTheme !== undefined) {
    dom.window.localStorage.setItem('estatecall-theme', storedTheme)
  }

  const scriptElement = dom.window.document.createElement('script')
  scriptElement.textContent = BOOT_SCRIPT
  dom.window.document.head.appendChild(scriptElement)

  const element = dom.window.document.documentElement
  return {
    dom,
    element,
    primary: element.style.getPropertyValue('--primary'),
    ring: element.style.getPropertyValue('--ring'),
    foreground: element.style.getPropertyValue('--primary-foreground'),
    monochrome: element.classList.contains('monochrome'),
    accent: element.getAttribute('data-accent'),
    accentHex: element.getAttribute('data-accent-hex'),
    styleText:
      dom.window.document.getElementById('estatecall-accent-style')
        ?.textContent ?? '',
  }
}

test('the boot script applies the stored accent before first paint', () => {
  const result = runBootScript('custom:#ff5722')

  assert.notEqual(result.primary, '', '--primary was not applied')
  assert.equal(result.ring, result.primary, '--ring must follow --primary')
  assert.notEqual(result.foreground, '')
  assert.equal(result.accent, 'custom')
  assert.equal(result.accentHex, '#ff5722')
  assert.equal(result.monochrome, false)
  // The dark-mode overrides live in a <style> the script injects.
  assert.match(result.styleText, /\.dark\{--primary:/)
  assert.match(result.styleText, /--ring:/)
})

test('the boot script falls back to the default accent', () => {
  const result = runBootScript(null)
  assert.notEqual(result.primary, '')
  assert.equal(result.accent, 'teal')
  assert.equal(result.accentHex, DEFAULT_ACCENT_HEX)
})

test('the boot script migrates the legacy monochrome theme into an accent', () => {
  const result = runBootScript(null, 'monochrome-dark')
  assert.equal(
    result.dom.window.localStorage.getItem('estatecall-theme'),
    'dark'
  )
  assert.equal(
    result.dom.window.localStorage.getItem(ACCENT_STORAGE_KEY),
    'monochrome'
  )
})

test('the boot script switches to monochrome for the monochrome accent', () => {
  const result = runBootScript('monochrome')
  assert.equal(result.monochrome, true)
  assert.equal(result.primary, '', 'a grayscale accent must not set a colour')
  assert.equal(result.ring, '')
})

/* ------------------------------------------------------------- runtime */

test('applyAccentToDocument writes the tokens the components read', () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost/',
  })
  const previous = globalThis.document
  ;(globalThis as Record<string, unknown>).document = dom.window.document

  try {
    applyAccentToDocument(parseAccent('custom:#3b82f6'))
    const html = dom.window.document.documentElement
    assert.notEqual(html.style.getPropertyValue('--primary'), '')
    assert.equal(
      html.style.getPropertyValue('--ring'),
      html.style.getPropertyValue('--primary')
    )
    assert.equal(html.classList.contains('monochrome'), false)
  } finally {
    ;(globalThis as Record<string, unknown>).document = previous
  }
})

test('the derived tokens follow the chosen hue in both modes', () => {
  const tokens = deriveAccentTokens('#ff5722')
  assert.match(tokens.light.primary, /^\d+ \d+% \d+%$/)
  assert.match(tokens.dark.primary, /^\d+ \d+% \d+%$/)
  assert.notEqual(tokens.light.primary, tokens.dark.primary)
})

/* --------------------------------------------------------------- theme */

/** The declarations of every rule whose selector mentions `theme`. */
function themeBlock(css: string, theme: string): string {
  const blocks: string[] = []
  const rule = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = rule.exec(css)) !== null) {
    const [, selector, body] = match
    if (!new RegExp(`\\.${theme}\\b`).test(selector)) continue
    blocks.push(body)
  }
  return blocks.join('\n')
}

test('every theme declares the tokens the components rely on', () => {
  const css = readFileSync(resolve(root, 'src/styles/globals.css'), 'utf8')

  for (const theme of ['dark', 'monochrome', 'monochrome-dark']) {
    const body = themeBlock(css, theme)
    assert.ok(body.length > 0, `the ${theme} theme block was not found`)

    for (const token of [
      '--primary:',
      '--primary-foreground:',
      '--ring:',
      '--sidebar:',
      '--sidebar-foreground:',
    ]) {
      assert.ok(body.includes(token), `the ${theme} theme is missing ${token}`)
    }
  }
})

/* ------------------------------------------------------------ components */

test('the installed components read the accent tokens instead of hard-coding colours', () => {
  const offenders: string[] = []

  for (const file of [
    'src/components/ui/button.tsx',
    'src/components/ui/badge.tsx',
    'src/components/ui/card.tsx',
    'src/components/ui/table.tsx',
    'src/components/ui/tabs.tsx',
    'src/components/ui/sidebar.tsx',
    'src/components/ui/input.tsx',
    'src/components/ui/select.tsx',
    'src/components/ui/dialog.tsx',
    'src/components/ui/alert-dialog.tsx',
    'src/components/ui/sheet.tsx',
    'src/components/ui/popover.tsx',
    'src/components/ui/dropdown-menu.tsx',
  ]) {
    const source = readFileSync(resolve(root, file), 'utf8')
    // A hex or an rgb() literal in a class string would ignore the accent.
    const literal = /["'`][^"'`]*?(#[0-9a-fA-F]{3,8}\b|rgba?\()/m.exec(source)
    if (literal) offenders.push(`${file}: ${literal[0].slice(0, 60)}`)
  }

  assert.deepEqual(offenders, [], 'components must colour themselves with tokens')
})
