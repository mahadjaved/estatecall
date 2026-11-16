'use client'

import { useCallback, useRef } from 'react'

/**
 * Lets a page share the bottom-right corner with the assistant's orb.
 *
 * Most pages need none of this: they scroll as a whole and the dashboard
 * leaves room under their last row. A page sized to the viewport, with its own
 * controls in that corner, points them out instead:
 *
 *   const composer = useKeepOrbAbove()      // the row that ends in Send
 *   const thread = useOrbClearance('end')   // the messages above it
 *
 *   <div ref={thread} className="overflow-y-auto">
 *     …messages…
 *     <div style={{ height: ORB_CLEARANCE }} />
 *   </div>
 *   <div ref={composer}>…</div>
 *
 * The orb then rests just above the row, following it as it grows, and the
 * newest message stays clear of the orb. A scroll area the orb is nowhere
 * near gets a clearance of zero, so a list can be pointed out even if it only
 * ends up under the orb on a phone. Without an orb on screen (the assistant is
 * off for this person) the hooks do nothing and the clearance is zero.
 */

/**
 * `row`: a control row the orb rests above. `scroll-area`: a list or panel,
 * which rests at its top. `thread`: a scroll area that rests at its end.
 */
export type CornerRole = 'row' | 'scroll-area' | 'thread'

/** Set on a `useOrbClearance` element while the orb covers part of it. */
export const ORB_CLEARANCE_PROPERTY = '--assistant-clearance'

/** A height or padding that keeps content inside a `useOrbClearance` element clear of the orb. */
export const ORB_CLEARANCE = `var(${ORB_CLEARANCE_PROPERTY}, 0px)`

const regions = new Map<HTMLElement, CornerRole>()
const listeners = new Set<() => void>()

/** The elements pages have pointed out. Read by the assistant; pages use the hooks. */
export function getCornerRegions(): ReadonlyMap<HTMLElement, CornerRole> {
  return regions
}

export function subscribeCornerRegions(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function useCornerRegion<T extends HTMLElement>(role: CornerRole): (element: T | null) => void {
  const current = useRef<T | null>(null)
  return useCallback(
    (element: T | null) => {
      if (current.current === element) return
      if (current.current) regions.delete(current.current)
      current.current = element
      if (element) regions.set(element, role)
      listeners.forEach((listener) => listener())
    },
    [role]
  )
}

/**
 * A ref for a control row that ends in the bottom-right corner, such as a
 * composer and its Send button. The orb rests just above it.
 */
export function useKeepOrbAbove<T extends HTMLElement = HTMLDivElement>() {
  return useCornerRegion<T>('row')
}

/**
 * A ref for a scroll area that ends in the bottom-right corner. While the orb
 * covers part of it, the element carries `--assistant-clearance`; use
 * `ORB_CLEARANCE` as a height or padding at the end of its content.
 *
 * Pass `'end'` for a message thread, which rests at its newest message: when
 * the room under it changes while it is showing that message, it is kept
 * there. Lists and panels rest at their top and are never scrolled.
 */
export function useOrbClearance<T extends HTMLElement = HTMLDivElement>(
  restsAt: 'start' | 'end' = 'start'
) {
  return useCornerRegion<T>(restsAt === 'end' ? 'thread' : 'scroll-area')
}
