/**
 * No-flash accent-color boot script — applies `data-accent` on <html>
 * before first paint, mirroring what `next-themes` does for light/dark
 * mode. A plain inline `<script>` (not an effect) so it runs before React
 * hydrates and before any CSS using `--primary` renders.
 */

import { ACCENT_STORAGE_KEY, DEFAULT_ACCENT, ACCENT_IDS } from '@/lib/themes'

const BOOT_SCRIPT = `
(function() {
  try {
    var v = localStorage.getItem(${JSON.stringify(ACCENT_STORAGE_KEY)});
    var valid = ${JSON.stringify(ACCENT_IDS)};
    var accent = (v && valid.indexOf(v) !== -1) ? v : ${JSON.stringify(DEFAULT_ACCENT)};
    document.documentElement.setAttribute('data-accent', accent);
  } catch (e) {}
})();
`

export function AccentBootScript() {
  // eslint-disable-next-line react/no-danger
  return <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
}
