/**
 * No-flash font boot script — sets the `data-font` attribute on <html> before
 * first paint from whatever the admin last picked, so the page never renders
 * in Inter and then reflows into Geist.
 *
 * Mirrors AccentBootScript. Kept self-contained (no runtime imports) because
 * it runs as an inline <script> before React hydrates.
 */

import { FONT_STORAGE_KEY } from '@/lib/fonts'

const BOOT_SCRIPT = `
(function() {
  try {
    var raw = localStorage.getItem(${JSON.stringify(FONT_STORAGE_KEY)}) || '';
    // Unknown/absent values fall through to the default, which is expressed as
    // the absence of the attribute so the base :root rule applies.
    if (raw === 'geist' || raw === 'system') {
      document.documentElement.setAttribute('data-font', raw);
    } else {
      document.documentElement.removeAttribute('data-font');
    }
  } catch (e) {}
})();
`

export function FontBootScript() {
  return <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
}
