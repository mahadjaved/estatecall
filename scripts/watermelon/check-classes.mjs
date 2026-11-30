#!/usr/bin/env node
/**
 * Tailwind class coverage check.
 *
 * Watermelon UI ships Tailwind **v4** components; this app runs Tailwind
 * **v3.4**. Tailwind never errors on a class it does not know — it simply
 * emits no CSS for it, so a v4-only utility silently renders as "no style".
 * This script is the safety net for the migration: it collects every class
 * used by a set of files, compiles them with the project's real Tailwind
 * config, and reports the classes that produced no rule.
 *
 * Usage:
 *   node scripts/watermelon/check-classes.mjs src/components/ui
 *   node scripts/watermelon/check-classes.mjs --allow field-sizing-content src/components/ui
 *
 * Exit code 1 when an unknown class is found, so it can gate a commit.
 */

import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync, writeFileSync, mkdtempSync } from 'node:fs'
import { join, resolve, extname } from 'node:path'
import { tmpdir } from 'node:os'

const ROOT = resolve(new URL('../..', import.meta.url).pathname)

/** Classes we knowingly ship as hand-written CSS (see globals.css). */
const allowList = new Set()
const args = process.argv.slice(2)
const targets = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--allow') {
    for (const c of (args[++i] ?? '').split(',')) {
      if (c.trim()) allowList.add(c.trim())
    }
  } else {
    targets.push(args[i])
  }
}

if (targets.length === 0) {
  console.error('usage: check-classes.mjs [--allow a,b] <file-or-dir>...')
  process.exit(2)
}

/* ------------------------------------------------------------------ files */

function walk(target) {
  const abs = resolve(ROOT, target)
  const out = []
  const stat = statSync(abs)
  if (stat.isFile()) return [abs]
  for (const entry of readdirSync(abs)) {
    const child = join(abs, entry)
    if (statSync(child).isDirectory()) out.push(...walk(child))
    else if (['.tsx', '.ts', '.jsx', '.js'].includes(extname(child))) out.push(child)
  }
  return out
}

const files = targets.flatMap(walk)

/* ---------------------------------------------------------------- classes */

/**
 * Pull candidate class tokens out of a source file.
 *
 * Only *class-bearing* positions are considered, otherwise every string in
 * the file (import paths, `data-slot` values, prop names) turns up as a
 * false positive:
 *
 *   - `className="..."` / `class="..."` attributes (string or template form)
 *   - string literals inside `cn(...)`, `cva(...)`, `clsx(...)`, `twMerge(...)`
 *   - string literals inside a `classNames={{ ... }}` object (react-day-picker)
 */
function extractClasses(source) {
  const found = new Set()
  const text = source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

  const harvest = (body) => {
    const literal = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
    let m
    while ((m = literal.exec(body)) !== null) {
      const value = m[2]
      if (!value || value.length > 4000) continue
      if (/^(https?:|\/|@\/|\.\/|\.\.\/)/.test(value)) continue
      if (value.includes('://')) continue
      for (const token of value.split(/\s+/)) {
        if (!token) continue
        if (!/^[*!a-z@[]/.test(token)) continue
        if (!/[a-z]/.test(token)) continue
        found.add(token)
      }
    }
  }

  // className / class attributes
  const attr = /\b(?:class|className)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\}|\{"([^"]*)"\})/g
  let a
  while ((a = attr.exec(text)) !== null) {
    harvest(a[1] ?? a[2] ?? a[3] ?? a[4] ?? '')
  }

  // Balanced call bodies for the class-composition helpers.
  const call = /\b(cn|cva|clsx|twMerge|buttonVariants)\s*\(/g
  let c
  while ((c = call.exec(text)) !== null) {
    let depth = 1
    let i = c.index + c[0].length
    const start = i
    while (i < text.length && depth > 0) {
      const ch = text[i]
      if (ch === '(') depth++
      else if (ch === ')') depth--
      i++
    }
    harvest(text.slice(start, i - 1))
  }

  // classNames={{ ... }} objects (react-day-picker) and modifiersClassNames
  const obj = /\b(?:classNames|modifiersClassNames)\s*=\s*\{\{([\s\S]*?)\}\}/g
  let o
  while ((o = obj.exec(text)) !== null) {
    harvest(o[1])
  }

  return found
}

const candidates = new Set()
for (const file of files) {
  for (const c of extractClasses(readFileSync(file, 'utf8'))) candidates.add(c)
}

/* ---------------------------------------------------------------- compile */

const work = mkdtempSync(join(tmpdir(), 'wm-classes-'))
const inputCss = join(work, 'in.css')
const probeHtml = join(work, 'probe.html')
const configPath = join(work, 'tailwind.config.cjs')

writeFileSync(inputCss, '@tailwind utilities;\n')
writeFileSync(
  probeHtml,
  `<div class="${[...candidates].join(' ')}"></div>\n`
)

// Reuse the app's real Tailwind config (jiti loads the .ts file) so theme
// tokens — colors, radii, shadows — resolve exactly as they do in the build.
let css = ''
try {
  css = execFileSync(
    'npx',
    [
      'tailwindcss',
      '-c',
      join(ROOT, 'tailwind.config.ts'),
      '-i',
      inputCss,
      '--content',
      probeHtml,
    ],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
} catch (err) {
  console.error('tailwind failed to compile the probe:', err.message)
  process.exit(2)
}

/* ----------------------------------------------------------------- diffing */

/**
 * Tailwind escapes class names in selectors (`:` → `\:`, `,` → `\2c `, …).
 * Rather than re-implement that escaping, read the generated CSS, unescape
 * every class selector it contains, and compare against the candidates.
 */
function unescapeClass(name) {
  return name
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\\(.)/g, '$1')
}

const generated = new Set()
const selectorRe = /([^{}]+)\{/g
let sel
while ((sel = selectorRe.exec(css)) !== null) {
  // Tailwind escapes a comma as `\2c ` (hex escape + space), so the token
  // pattern has to accept a hex escape *with* its trailing space.
  const classRe = /\.((?:\\[\da-fA-F]{1,6}\s?|\\.|[^\s.,:>+~()[\]{}])+)/g
  let cls
  while ((cls = classRe.exec(sel[1])) !== null) {
    generated.add(unescapeClass(cls[1]))
  }
}

const missing = []
for (const candidate of candidates) {
  if (allowList.has(candidate)) continue
  if (generated.has(candidate)) continue
  missing.push(candidate)
}

if (missing.length === 0) {
  console.log(`✓ ${files.length} files, ${candidates.size} classes — every class compiles under Tailwind v3.`)
  process.exit(0)
}

console.log(`✗ ${missing.length} class(es) produce no CSS under Tailwind v3:\n`)
for (const m of missing.sort()) console.log('  ' + m)
console.log(
  '\nAdd a transform for each of these in scripts/watermelon/install.mjs, ' +
    'or pass --allow <class> if it is provided by hand-written CSS.'
)
process.exit(1)
