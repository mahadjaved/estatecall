'use client'

import { useEffect } from 'react'

/**
 * Fixes Chrome "Desktop site" on phone.
 *
 * When user enables "Desktop site" on Chrome Android, the browser sends a
 * desktop UA (X11; Linux x86_64) but the viewport is still small (device-width).
 * Tailwind's `lg` breakpoint (1024px) then stays false, so the dashboard keeps
 * showing the mobile Sheet and `lg:hidden` launcher, making it feel like
 * "everything smaller but not true desktop".
 *
 * This component detects that situation (touch device, UA says desktop, viewport
 * <1024) and switches the viewport meta to a fixed desktop width (1280px).
 * The browser then scales the 1280px layout down to fit the phone screen,
 * so `lg:flex`, `md:block`, etc. become true and the full desktop sidebar
 * appears — true desktop mode.
 */
export function ViewportDesktopFix() {
  useEffect(() => {
    const apply = () => {
      const ua = navigator.userAgent || ''
      const isMobileUA = /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)
      const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0
      // Small viewport but UA says desktop + touch => phone in desktop mode
      if (!isMobileUA && isTouch && window.innerWidth < 1024) {
        let meta = document.querySelector('meta[name="viewport"]') as HTMLMetaElement | null
        if (!meta) {
          meta = document.createElement('meta')
          meta.name = 'viewport'
          document.head.appendChild(meta)
        }
        // Only override if currently device-width; avoid loop if already set
        if (meta.content.includes('device-width')) {
          meta.content = 'width=1280, initial-scale=1'
        }
      }
    }

    apply()
    // Re-check on resize/orientation change
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [])

  return null
}
