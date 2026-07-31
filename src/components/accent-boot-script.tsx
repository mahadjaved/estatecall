/**
 * No-flash accent-color boot script — applies --primary / --ring on <html>
 * before first paint from whatever the admin last picked (Teal preset or a
 * custom hex). Mirrors what next-themes does for light/dark mode.
 * Respects monochrome theme by skipping accent application when monochrome is active.
 */

import { ACCENT_STORAGE_KEY, DEFAULT_ACCENT_HEX } from '@/lib/themes'

// The script is intentionally self-contained (no imports at runtime) so it
// can run as an inline <script> before React hydrates. Colour math is
// duplicated here on purpose.
const BOOT_SCRIPT = `
(function() {
  try {
    var KEY = ${JSON.stringify(ACCENT_STORAGE_KEY)};
    var DEFAULT_HEX = ${JSON.stringify(DEFAULT_ACCENT_HEX)};
    var raw = localStorage.getItem(KEY) || '';
    var legacy = { teal: DEFAULT_HEX, violet: '#7c3aed', emerald: '#059669', amber: '#d97706', rose: '#e11d48' };

    // Respect monochrome — do not overwrite grayscale primary
    var rootEarly = document.documentElement;
    var themeRaw = localStorage.getItem('estatecall-theme') || localStorage.getItem('theme') || '';
    // next-themes stores theme under 'theme' or we store custom key; also check class
    if (rootEarly.classList.contains('monochrome') || rootEarly.classList.contains('monochrome-dark') || themeRaw.indexOf('monochrome') !== -1) {
      return;
    }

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

    var hex = DEFAULT_HEX;
    if (raw.indexOf('custom:') === 0) {
      hex = norm(raw.slice(7)) || DEFAULT_HEX;
    } else if (legacy[raw]) {
      hex = legacy[raw];
    } else {
      hex = norm(raw) || DEFAULT_HEX;
    }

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

    var hsl = rgbToHsl(hexToRgb(hex).r, hexToRgb(hex).g, hexToRgb(hex).b);
    var lightL = Math.min(42, Math.max(22, hsl.l > 55 ? 36 : hsl.l));
    var darkL = Math.min(62, Math.max(42, hsl.l < 40 ? 50 : Math.min(hsl.l + 12, 60)));
    var sat = Math.min(90, Math.max(40, hsl.s));
    var lightPrimary = hsl.h + ' ' + sat + '% ' + lightL + '%';
    var darkPrimary = hsl.h + ' ' + Math.max(40, sat - 8) + '% ' + darkL + '%';
    var lightFg = lum(hex) > 0.45 ? '0 0% 10%' : '0 0% 100%';
    var darkApprox = hslToHex(hsl.h, Math.max(40, sat - 8), darkL);
    var darkFg = lum(darkApprox) > 0.45 ? '0 0% 10%' : '0 0% 100%';

    var root = document.documentElement;
    // Double-check monochrome again at apply time (class may have been added by theme boot)
    if (root.classList.contains('monochrome') || root.classList.contains('monochrome-dark')) return;
    root.style.setProperty('--primary', lightPrimary);
    root.style.setProperty('--primary-foreground', lightFg);
    root.style.setProperty('--ring', lightPrimary);
    root.setAttribute('data-accent', raw === 'teal' || hex === DEFAULT_HEX ? 'teal' : 'custom');
    root.setAttribute('data-accent-hex', hex);

    var tag = document.getElementById('estatecall-accent-style');
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'estatecall-accent-style';
      document.head.appendChild(tag);
    }
    tag.textContent = '.dark{--primary:' + darkPrimary + ';--primary-foreground:' + darkFg + ';--ring:' + darkPrimary + ';}' +
                      '.monochrome-dark, .dark.monochrome, .monochrome.dark { --primary: 0 0% 96%; --primary-foreground: 0 0% 9%; --ring: 0 0% 96%; }' +
                      '.monochrome { --primary: 0 0% 9%; --primary-foreground: 0 0% 98%; --ring: 0 0% 9%; }';
  } catch (e) {}
})();
`

export function AccentBootScript() {
  // eslint-disable-next-line react/no-danger
  return <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
}
