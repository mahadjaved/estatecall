/**
 * No-flash accent-color boot script — applies --primary / --ring on <html>
 * before first paint from whatever the admin last picked (preset,
 * monochrome, or a legacy custom color). Mirrors what next-themes does for light/dark mode.
 * When the saved accent is monochrome it adds the grayscale class instead of
 * applying a colored accent.
 */

import { ACCENT_PRESETS, ACCENT_STORAGE_KEY, DEFAULT_ACCENT_HEX } from '@/lib/themes'

// The script is intentionally self-contained (no imports at runtime) so it
// can run as an inline <script> before React hydrates. Colour math is
// duplicated here on purpose.
const BOOT_SCRIPT = `
(function() {
  try {
    var KEY = ${JSON.stringify(ACCENT_STORAGE_KEY)};
    var DEFAULT_HEX = ${JSON.stringify(DEFAULT_ACCENT_HEX)};
    var THEME_KEY = 'estatecall-theme';

    // Migration: monochrome used to be a next-themes mode. It is now an accent
    // choice, so move any legacy monochrome *theme* into the accent dimension
    // and map its base to light/dark. Runs before next-themes' own script.
    try {
      var legacyTheme = localStorage.getItem(THEME_KEY);
      if (legacyTheme === 'monochrome' || legacyTheme === 'monochrome-dark') {
        localStorage.setItem(THEME_KEY, legacyTheme === 'monochrome-dark' ? 'dark' : 'light');
        localStorage.setItem(KEY, 'monochrome');
      }
    } catch (e) {}

    var raw = localStorage.getItem(KEY) || '';
    var presets = ${JSON.stringify(ACCENT_PRESETS.map(({ id, hex }) => ({ id, hex })))};
    var legacy = { violet: '#7c3aed', emerald: '#059669', amber: '#d97706', rose: '#e11d48' };

    // Monochrome is an accent choice (not a theme). If the stored accent is
    // monochrome, add the grayscale class and skip any colored accent so the
    // CSS-driven grayscale is what paints before React hydrates.
    if (raw === 'monochrome') {
      document.documentElement.classList.add('monochrome');
      return;
    }
    // Defensive: clear any stray grayscale class when applying a colored accent.
    document.documentElement.classList.remove('monochrome');

    function norm(h) {
      if (!h) return null;
      h = String(h).trim();
      if (h.charAt(0) !== '#') h = '#' + h;
      if (/^#[0-9a-fA-F]{3}$/.test(h)) {
        h = '#' + h[1]+h[1]+h[2]+h[2]+h[3]+h[3];
      }
      if (!/^#[0-9a-fA-F]{6}$/.test(h)) return null;
      return h.toLowerCase();
    }

    var named = presets.find(function(preset) { return preset.id === raw; });
    var storedHex = raw.indexOf('custom:') === 0 ? raw.slice(7) : legacy[raw] || raw;
    var hex = named ? named.hex : norm(storedHex) || DEFAULT_HEX;
    var preset = named || presets.find(function(option) { return option.hex === hex; });

    function hexToRgb(h) {
      return {
        r: parseInt(h.slice(1,3), 16),
        g: parseInt(h.slice(3,5), 16),
        b: parseInt(h.slice(5,7), 16)
      };
    }
    function rgbToHsl(r,g,b) {
      r/=255; g/=255; b/=255;
      var max=Math.max(r,g,b), min=Math.min(r,g,b), l=(max+min)/2, h=0, s=0;
      if (max!==min) {
        var d=max-min;
        s=l>0.5?d/(2-max-min):d/(max+min);
        switch(max){
          case r: h=((g-b)/d+(g<b?6:0))/6; break;
          case g: h=((b-r)/d+2)/6; break;
          default: h=((r-g)/d+4)/6;
        }
      }
      return { h: Math.round(h*360), s: Math.round(s*100), l: Math.round(l*100) };
    }
    function lum(h) {
      var c=hexToRgb(h);
      var lin=[c.r,c.g,c.b].map(function(v){
        v/=255; return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);
      });
      return 0.2126*lin[0]+0.7152*lin[1]+0.0722*lin[2];
    }
    function hslToHex(h,s,l){
      s/=100; l/=100;
      var a=s*Math.min(l,1-l);
      function f(n){
        var k=(n+h/30)%12;
        var c=l-a*Math.max(Math.min(k-3,9-k,1),-1);
        return Math.round(255*c).toString(16).padStart(2,'0');
      }
      return '#'+f(0)+f(8)+f(4);
    }

    var root = document.documentElement;
    var hsl = rgbToHsl(hexToRgb(hex).r, hexToRgb(hex).g, hexToRgb(hex).b);
    // Black, white, grayscale, and near-extreme values have no dependable
    // hue. Never manufacture saturation from them: use monochrome instead.
    if (hsl.s <= 8 || hsl.l <= 10 || hsl.l >= 90) {
      root.classList.add('monochrome');
      root.setAttribute('data-accent', 'monochrome');
      root.setAttribute('data-accent-hex', hex);
      return;
    }

    function foreground(h) {
      var value = lum(h);
      return (value + 0.05) / (lum('#1a1a1a') + 0.05) >= 1.05 / (value + 0.05)
        ? '0 0% 10%'
        : '0 0% 100%';
    }

    var lightS = Math.min(94, Math.max(48, hsl.s + 8));
    var lightL = Math.min(44, Math.max(26, hsl.l - 8));
    var darkS = Math.min(82, Math.max(36, hsl.s - 10));
    var darkL = Math.min(68, Math.max(52, hsl.l + 14));
    function contrast(a,b) {
      var first = lum(a), second = lum(b);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    }
    while (contrast(hslToHex(hsl.h, lightS, lightL), '#f2f3f4') < 6) lightL--;
    while (contrast(hslToHex(hsl.h, darkS, darkL), '#242424') < 6) darkL++;
    var lightPrimary = hsl.h + ' ' + lightS + '% ' + lightL + '%';
    var darkPrimary = hsl.h + ' ' + darkS + '% ' + darkL + '%';
    var lightApprox = hslToHex(hsl.h, lightS, lightL);
    var darkApprox = hslToHex(hsl.h, darkS, darkL);
    var lightFg = foreground(lightApprox);
    var darkFg = foreground(darkApprox);

    root.style.setProperty('--primary', 'var(--estatecall-mode-primary, ' + lightPrimary + ')');
    root.style.setProperty('--primary-foreground', 'var(--estatecall-mode-primary-foreground, ' + lightFg + ')');
    root.style.setProperty('--ring', 'var(--primary)');
    root.style.setProperty('--estatecall-dark-primary', darkPrimary);
    root.style.setProperty('--estatecall-dark-primary-foreground', darkFg);
    root.setAttribute('data-accent', preset ? preset.id : 'custom');
    root.setAttribute('data-accent-hex', hex);
  } catch (e) {}
})();
`

export function AccentBootScript() {
  return <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
}
