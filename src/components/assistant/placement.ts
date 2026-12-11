/**
 * Where the assistant's orb sits, and how pages make room for it.
 *
 * The orb is fixed to the bottom-right corner. Three things decide the rest:
 *
 * - What else lives in that corner on every page (`AssistantAnchor`): the
 *   bottom dock, or the navigation button phones get instead of a sidebar.
 * - Pages that scroll as a whole keep a strip of bottom padding free, so their
 *   last row can always be scrolled clear of the orb (`reservesOrbClearance`).
 * - Pages sized to the viewport instead point out the control row that owns
 *   the corner and the scroll areas that end in it (`use-assistant-corner`).
 *   `resolveOrbGeometry` then rests the orb just above that row and works out
 *   how much of each scroll area it covers.
 *
 * Nothing in this file touches the DOM, so all of it can be tested directly.
 */

export type AssistantAnchor = 'corner' | 'above-nav-button' | 'above-dock'

/** Distance from the bottom edge to the orb when nothing is in its way, in rem. */
export const ANCHOR_BOTTOM_REM: Record<AssistantAnchor, number> = {
  // The usual spot: 1.5rem from the corner, like the page gutter.
  corner: 1.5,
  // The phone navigation button is 1.5rem up and 3rem tall; 0.75rem gap.
  'above-nav-button': 5.25,
  // The dock is 12px up and 60px tall; 1rem gap.
  'above-dock': 5.5,
}

export function getAssistantAnchor(options: { dock: boolean; navButton: boolean }): AssistantAnchor {
  // Dock mode replaces the sidebar on every screen size, phones included, so
  // there is no navigation button to clear when it is on.
  if (options.dock) return 'above-dock'
  return options.navButton ? 'above-nav-button' : 'corner'
}

/**
 * The distance from the bottom edge the orb rests at before any measured row
 * is taken into account, in rem.
 *
 * In dock mode the dock is centred, so on a wide screen it stops short of the
 * orb's corner. It is therefore measured as a row like any other (see
 * `use-orb-position`): the orb tucks into the corner beside it, and lifts only
 * when the dock actually reaches underneath. The corner is the base for that
 * reason. `ANCHOR_BOTTOM_REM['above-dock']` keeps its value as the worst case
 * the page padding reserves (`main-container.tsx`), where the orb may end up.
 */
export function anchorBottomRem(anchor: AssistantAnchor): number {
  return anchor === 'above-dock' ? ANCHOR_BOTTOM_REM.corner : ANCHOR_BOTTOM_REM[anchor]
}

/**
 * Pages sized to the viewport. They do not scroll as a whole, so bottom
 * padding would only give them a scrollbar with nothing to scroll to.
 */
const FITTED_ROUTES = ['/admin/whatsapp', '/admin/tickets', '/admin/website']

/** Whether the page container should leave bottom padding for the orb. */
export function reservesOrbClearance(pathname: string | null | undefined): boolean {
  if (!pathname) return true
  return !FITTED_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))
}

/** The orb's diameter, in px. */
export const ORB_SIZE = 56
/** The gap between the orb and a control row it rests on. */
export const ORB_GAP = 12
/** The room kept free above the orb inside a scroll area. */
export const ORB_AIR = 8

/** An element's box in viewport coordinates, as `getBoundingClientRect` reports it. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface OrbGeometryInput {
  viewportHeight: number
  /** Distance from the bottom edge to the orb when nothing is in its way, in px. */
  anchorBottom: number
  /** The orb's horizontal span. */
  orbLeft: number
  orbRight: number
  /** Control rows the orb has to stay above. */
  rows: Box[]
  /** Scroll areas that want to know how much of their lower edge the orb covers. */
  scrollAreas: Box[]
}

export interface OrbGeometry {
  /** Distance from the bottom edge to the orb, in px. */
  bottom: number
  /** For each scroll area, in the order given: how many px to keep free at its lower edge. */
  clearances: number[]
}

export function resolveOrbGeometry(input: OrbGeometryInput): OrbGeometry {
  const { viewportHeight, orbLeft, orbRight } = input
  const underOrb = (box: Box) =>
    box.right > box.left && box.bottom > box.top && box.right > orbLeft && box.left < orbRight

  // Rows are measured from the bottom edge, like the orb itself.
  const rows = input.rows.filter(underOrb).map((row) => ({
    from: viewportHeight - row.bottom,
    to: viewportHeight - row.top,
  }))

  // Rest the orb above every row it would otherwise touch. Clearing one row
  // can bring it against the next one up (an attachment strip above a
  // composer), so repeat until it is clear; each pass can only raise it.
  let bottom = input.anchorBottom
  for (let pass = 0; pass <= rows.length; pass += 1) {
    let raised = bottom
    for (const row of rows) {
      const touches = row.to + ORB_GAP > raised && row.from < raised + ORB_SIZE
      if (touches) raised = row.to + ORB_GAP
    }
    if (raised === bottom) break
    bottom = raised
  }
  bottom = Math.round(bottom)

  const clearances = input.scrollAreas.map((area) => {
    if (!underOrb(area)) return 0
    const from = viewportHeight - area.bottom
    const to = viewportHeight - area.top
    const covers = bottom < to && bottom + ORB_SIZE > from
    if (!covers) return 0
    return Math.max(0, Math.round(Math.min(bottom + ORB_SIZE + ORB_AIR, to) - from))
  })

  return { bottom, clearances }
}
