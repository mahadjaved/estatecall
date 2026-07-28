import fs from 'node:fs'
import path from 'node:path'

/**
 * Server-side discovery: walk `src/` for every `*.setting.tsx` file and
 * return its module specifier relative to `src` (no extension), suitable
 * for `import(`@/${specifier}`)` on the client.
 *
 * This is the entire "wiring" a new setting needs — dropping a correctly
 * named file anywhere under `src/` is enough for it to be found. There is
 * no manifest file to append to and no build step that has to be told
 * about it ahead of time.
 *
 * Runs once per request (Settings page render) via `fs.readdirSync`, which
 * is fast enough for a settings page (dozens of files, not thousands) and
 * avoids any bundler-specific glob/context-module API. `node_modules` and
 * `.next` are skipped for obvious reasons; nothing else is excluded, so a
 * setting file can live next to the feature it configures (colocated with
 * its API route, its parent page, wherever makes sense) rather than in one
 * mandatory folder.
 */
export function discoverSettingModules(rootDir: string = path.join(process.cwd(), 'src')): string[] {
  const out: string[] = []

  function walk(dir: string) {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && entry.name.endsWith('.setting.tsx')) {
        const rel = path.relative(rootDir, full).replace(/\.setting\.tsx$/, '')
        out.push(rel.split(path.sep).join('/'))
      }
    }
  }

  walk(rootDir)
  out.sort()
  return out
}
