'use client'

import { useEffect, useState, type RefObject } from 'react'
import {
  ORB_CLEARANCE_PROPERTY,
  getCornerRegions,
  subscribeCornerRegions,
} from '@/hooks/use-assistant-corner'
import { anchorBottomRem, resolveOrbGeometry, type AssistantAnchor, type Box } from './placement'

/** The element that scrolls: the area itself, or the viewport inside a Radix ScrollArea. */
function findScroller(area: HTMLElement): HTMLElement | null {
  if (/^(auto|scroll)$/.test(getComputedStyle(area).overflowY)) return area
  return area.querySelector<HTMLElement>('[data-radix-scroll-area-viewport]')
}

function isAtEnd(scroller: HTMLElement): boolean {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 1
}

/** Longer than the entrance animations pages use (up to 700ms). */
const SETTLE_MS = 750

/**
 * Measures the control rows and scroll areas pages have pointed out (see
 * `use-assistant-corner`) and returns how far from the bottom edge the orb
 * should sit, in px. It also tells each scroll area how much room to keep
 * free under its content.
 *
 * Returns null until the first measurement; the caller falls back to the
 * anchor, which is also the answer whenever nothing is in the way.
 */
export function useOrbPosition(
  orbRef: RefObject<HTMLElement>,
  anchor: AssistantAnchor
): number | null {
  const [bottom, setBottom] = useState<number | null>(null)

  useEffect(() => {
    let queued = false
    let stopped = false
    const observed = new Set<HTMLElement>()

    function measure() {
      queued = false
      const orb = orbRef.current
      if (stopped || !orb) return

      const regions = getCornerRegions()
      for (const element of regions.keys()) {
        if (observed.has(element)) continue
        observed.add(element)
        observer?.observe(element, { box: 'border-box' })
      }
      for (const element of observed) {
        if (regions.has(element)) continue
        observed.delete(element)
        observer?.unobserve(element)
      }

      const rows: Box[] = []
      const scrollAreas: Box[] = []
      const scrollElements: { element: HTMLElement; restsAtEnd: boolean }[] = []
      for (const [element, role] of regions) {
        const box = element.getBoundingClientRect()
        if (role === 'row') {
          rows.push(box)
        } else {
          scrollAreas.push(box)
          scrollElements.push({ element, restsAtEnd: role === 'thread' })
        }
      }

      // The floating dock is a page-level obstacle rather than a page
      // control: nothing points it out through `use-assistant-corner`, so it
      // would be invisible to the geometry. Feed its box in as one more row
      // whenever it is on screen — the dock sits centered at the bottom, so
      // on narrow viewports it reaches under the orb while on wide ones it
      // clears it entirely and the filter drops it.
      const dock = document.querySelector<HTMLElement>('.dock')
      if (dock) rows.push(dock.getBoundingClientRect())

      const root = document.documentElement
      const rem = parseFloat(getComputedStyle(root).fontSize) || 16
      const orbBox = orb.getBoundingClientRect()
      const geometry = resolveOrbGeometry({
        viewportHeight: root.clientHeight,
        anchorBottom: anchorBottomRem(anchor) * rem,
        orbLeft: orbBox.left,
        orbRight: orbBox.right,
        rows,
        scrollAreas,
      })

      setBottom(geometry.bottom)
      scrollElements.forEach(({ element, restsAtEnd }, index) => {
        const value = `${geometry.clearances[index]}px`
        if (element.style.getPropertyValue(ORB_CLEARANCE_PROPERTY) === value) return
        // Room appearing under a thread that is showing its newest message
        // would push that message out of view (say the orb moves over the
        // thread when a side panel closes). A thread that is at its end stays
        // at its end; one scrolled back to older messages is left alone, and
        // so is anything that rests at its top.
        const scroller = restsAtEnd ? findScroller(element) : null
        const stayAtEnd = scroller !== null && isAtEnd(scroller)
        element.style.setProperty(ORB_CLEARANCE_PROPERTY, value)
        if (stayAtEnd && scroller) scroller.scrollTop = scroller.scrollHeight
      })
    }

    // Resizes arrive in bursts (a composer growing resizes the thread above
    // it too), so those are measured once, after them and before the next paint.
    function schedule() {
      if (queued) return
      queued = true
      queueMicrotask(measure)
    }

    // A fitted page can still end up scrolling on a very short screen, which
    // moves its control row without resizing anything.
    function onScroll(event: Event) {
      const target = event.target
      if (target instanceof Element && target.hasAttribute('data-dashboard-scroll')) schedule()
    }

    // A page points its elements out while React attaches their refs, and
    // scrolls its thread to the newest message in an effect, which runs after
    // that. Measuring right away, not a moment later, means the room under
    // that message is already there when the page scrolls to it.
    //
    // Pages also animate in, and a transform moves an element without
    // resizing it, so nothing reports where it came to rest: look once more
    // when the entrance has had time to finish.
    let settleTimer: number | undefined
    function onRegionsChange() {
      measure()
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(schedule, SETTLE_MS)
    }

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    const unsubscribe = subscribeCornerRegions(onRegionsChange)
    window.addEventListener('resize', schedule)
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    measure()
    settleTimer = window.setTimeout(schedule, SETTLE_MS)

    return () => {
      stopped = true
      window.clearTimeout(settleTimer)
      observer?.disconnect()
      unsubscribe()
      window.removeEventListener('resize', schedule)
      document.removeEventListener('scroll', onScroll, { capture: true })
      // The orb is leaving (the assistant was switched off, or the dashboard
      // is unmounting): nothing needs to keep room for it any more.
      for (const [element, role] of getCornerRegions()) {
        if (role !== 'row') element.style.removeProperty(ORB_CLEARANCE_PROPERTY)
      }
    }
  }, [orbRef, anchor])

  return bottom
}
