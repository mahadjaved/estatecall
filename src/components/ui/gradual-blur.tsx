'use client'

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'

import './gradual-blur.css'

/**
 * Progressive edge blur — a stack of masked backdrop-blur layers that ramp from
 * sharp at the inner edge to full blur at the viewport edge.
 *
 * Two behaviours matter for how it feels, and they are separate:
 *
 *  - The *ramp* is a property of the layer stack, so it always looks smooth.
 *    Nothing here snaps: each layer carries its own gradient mask and the
 *    blur is continuous across them. Earlier hand-rolled fades alternated
 *    between a visible and invisible gradient, which is what made the top of
 *    the dashboard look choppy while scrolling.
 *
 *  - The *reveal* is progressive and tied to scroll position. Instead of
 *    toggling visibility at a threshold, `reveal` (0..1) scales the whole
 *    ramp — every layer's blur radius and the tint wash — and the component
 *    tweens that number in a rAF loop, so the effect grows out of the page
 *    over the first few dozen pixels of scroll and recedes the same way. It is
 *    written straight through under prefers-reduced-motion.
 *
 * Set `scrollReveal` to drive that from the scroll container, or pass
 * `reveal` directly to own the value (e.g. from a scroll listener that also
 * needs it for other chrome).
 */
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

/** Live `prefers-reduced-motion` flag; the reveal skips its tween when set. */
function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return reduced
}

type Position = 'top' | 'bottom' | 'left' | 'right'
type Target = 'parent' | 'page'
type Curve = 'linear' | 'bezier' | 'ease-in' | 'ease-out' | 'ease-in-out'

const CURVES: Record<Curve, (t: number) => number> = {
  linear: (t) => t,
  bezier: (t) => t * t * (3 - 2 * t),
  'ease-in': (t) => t * t,
  'ease-out': (t) => 1 - (1 - t) * (1 - t),
  'ease-in-out': (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
}

const DIRECTIONS: Record<Position, string> = {
  top: 'to top',
  bottom: 'to bottom',
  left: 'to left',
  right: 'to right',
}

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1)

const toLength = (value: string | number) => (typeof value === 'number' ? `${value}px` : value)

const toTime = (value: string | number) => (typeof value === 'number' ? `${value}s` : value)

const findScroller = (
  container: string | HTMLElement | RefObject<HTMLElement | null> | undefined,
  root: HTMLElement,
  target: Target,
  vertical: boolean
): HTMLElement | Window | null => {
  if (container) {
    if (typeof container === 'string') return document.querySelector<HTMLElement>(container)
    return 'current' in container ? container.current : container
  }
  if (target === 'page') return window
  const parent = root.parentElement
  if (!parent) return null
  const scrolls = (node: Element) => {
    const style = getComputedStyle(node)
    return /(auto|scroll|overlay)/.test(vertical ? style.overflowY : style.overflowX)
  }
  const sibling = Array.from(parent.children).find((child): child is HTMLElement => child !== root && scrolls(child))
  return sibling || (scrolls(parent) ? parent : null)
}

export interface GradualBlurProps {
  position?: Position
  target?: Target
  height?: string | number
  width?: string | number
  strength?: number
  layers?: number
  curve?: Curve
  exponential?: boolean
  opacity?: number
  /**
   * Colour boost applied to the backdrop inside the blurred band.
   *
   * Above 1 amplifies whatever colour is behind the edge, which is what made
   * the light-mode page edge read as a tinted haze rather than as blur; below 1
   * drains colour. The default is exactly 1, i.e. no saturate() is emitted at
   * all, so the effect is pure blur and cannot introduce colour of its own.
   */
  saturation?: number
  tint?: string
  autoHide?: boolean
  container?: string | HTMLElement | RefObject<HTMLElement | null>
  duration?: number | string
  easing?: string
  zIndex?: number
  className?: string
  style?: CSSProperties
  /** Controlled reveal, 0 (hidden) .. 1 (full). Used instead of `autoHide`. */
  reveal?: number
  /**
   * How strongly the pointer softens the edge. Below 1 the whole ramp eases
   * off while the pointer is inside the edge (blur radii and tint wash alike)
   * and returns to full strength on leave; above 1 deepens it. 1 disables the
   * listeners entirely. Note this is *not* hover-brightening: moving into the
   * blur makes it recede, which is what keeps the content under the pointer
   * readable while the header is being used.
   */
  hoverIntensity?: number
  /** Drive `reveal` from the scroll container: 0 at the top, 1 after `revealDistance`. */
  scrollReveal?: boolean
  /** Scroll distance (px) over which `scrollReveal` ramps in. */
  revealDistance?: number
  /**
   * How long the ramp takes to grow/shrink, in ms. 0 removes the animation.
   * This is a duration rather than a CSS transition on purpose: the reveal
   * moves a custom property, and custom properties only transition where
   * they are registered with a type — animating the number here works
   * everywhere and collapses to a no-op under prefers-reduced-motion.
   */
  revealDuration?: number
}

const GradualBlur = ({
  position = 'bottom',
  target = 'parent',
  height = '6rem',
  width,
  strength = 2,
  layers = 8,
  curve = 'linear',
  exponential = true,
  opacity = 1,
  saturation = 1,
  tint = 'transparent',
  autoHide = false,
  container,
  hoverIntensity = 1,
  duration = 0.3,
  easing = 'ease-out',
  zIndex = 1000,
  className = '',
  style,
  reveal: revealProp,
  scrollReveal = false,
  revealDistance = 48,
  revealDuration = 420,
}: GradualBlurProps) => {
  const rootRef = useRef<HTMLDivElement>(null)
  const edge: Position = DIRECTIONS[position] ? position : 'bottom'
  const vertical = edge === 'top' || edge === 'bottom'

  const stack = useMemo(() => {
    const count = Math.min(Math.max(Math.round(layers) || 1, 1), 16)
    const shape = CURVES[curve] || CURVES.linear
    const maxBlur = Math.max(strength, 0) * 12
    const level = (u: number) => {
      const t = shape(clamp01(u))
      return maxBlur * (exponential ? (Math.pow(2, 4 * t) - 1) / 15 : t)
    }
    const boost = Math.pow(Math.max(saturation, 0), 1 / count)
    // The hover response rides on the same backdrop-filter transition, so it
    // gets a floor that is slow enough to read as a fade rather than a snap.
    const fadeTime = typeof duration === 'number' ? Math.max(duration, 0.28) : duration
    const fade = `${toTime(fadeTime)} ${easing}`
    const direction = DIRECTIONS[edge]
    const steps: CSSProperties[] = []
    for (let i = 0; i < count; i++) {
      const from = level(i / count)
      const to = level((i + 1) / count)
      const radius = Math.sqrt(Math.max(to * to - from * from, 0))
      // The hover factor multiplies the blur radius as well as the wash, so
      // moving the pointer into the edge visibly softens the whole ramp
      // instead of only lifting its tint. It multiplies the reveal rather than
      // replacing it, so hovering an edge that has not begun to reveal cannot
      // pull it into view.
      const filter = [
        `blur(calc(${radius.toFixed(3)}px * var(--gradual-blur-reveal, 1) * var(--gradual-blur-hover, 1)))`,
        boost !== 1 ? `saturate(calc(1 + ${(boost - 1).toFixed(4)} * var(--gradual-blur-reveal, 1)))` : '',
      ]
        .filter(Boolean)
        .join(' ')
      const mask = `linear-gradient(${direction}, transparent ${((i / count) * 100).toFixed(2)}%, #000 ${(((i + 1) / count) * 100).toFixed(2)}%)`
      steps.push({
        position: 'absolute',
        inset: 0,
        borderRadius: 'inherit',
        backdropFilter: filter,
        WebkitBackdropFilter: filter,
        maskImage: mask,
        WebkitMaskImage: mask,
        // `opacity` scales the whole stack; the reveal is applied in the
        // filter above so the ramp grows in place instead of cross-fading.
        opacity: opacity === 1 ? undefined : opacity,
        transition: `backdrop-filter ${fade}, -webkit-backdrop-filter ${fade}`,
      })
    }
    const stops = Array.from({ length: 9 }, (_, k) => {
      const u = k / 8
      const t = shape(u)
      const alpha = t * t * t * (t * (t * 6 - 15) + 10)
      return `rgba(0, 0, 0, ${alpha.toFixed(3)}) ${(u * 100).toFixed(1)}%`
    }).join(', ')
    const tintMask = `linear-gradient(${direction}, ${stops})`
    const wash: CSSProperties | null =
      tint && tint !== 'transparent'
        ? {
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            background: tint,
            maskImage: tintMask,
            WebkitMaskImage: tintMask,
            opacity: 'calc(var(--gradual-blur-reveal, 1) * min(var(--gradual-blur-hover, 1), 1))' as unknown as number,
            transition: `opacity ${fade}`,
          }
        : null
    return { steps, wash }
  }, [layers, curve, strength, exponential, saturation, duration, easing, edge, opacity, tint])

  /**
   * Writes the reveal onto the root as a custom property.
   *
   * `--gradual-blur-reveal` drives every layer's blur radius (and the wash's
   * opacity) through CSS, so scroll frames cost one property write instead of
   * a React render of the whole stack.
   *
   * Values are tweened with rAF rather than left to a CSS transition: custom
   * properties are only interpolable once registered via @property, which is
   * not universal, and an unregistered one would snap. The tween is what keeps
   * the blur growing smoothly out of the page over a few frames; it is
   * skipped under prefers-reduced-motion, where the value is written straight
   * through.
   */
  // Starts at 0, matching what the scroll effect writes on its first run (the
  // top of the page). A ref seeded with 1 would make that first write a
  // one-frame flash of full blur before the tween pulled it back down.
  const revealRef = useRef(0)
  const frameRef = useRef(0)
  const targetRef = useRef(0)

  /**
   * The tween driver. Held in a ref rather than a useCallback because the
   * loop restarts itself when a new target lands mid-flight — a self-reference
   * that a const function cannot express without being read before it is
   * assigned.
   */
  const writeRevealRef = useRef<(value: number, animate: boolean) => void>(() => {})

  // Layout effect, not a passive one: the scroll effect below calls this on its
  // very first run, which happens before passive effects flush.
  useIsomorphicLayoutEffect(() => {
    writeRevealRef.current = (value: number, animate: boolean) => {
      const root = rootRef.current
      if (!root) return
      const to = clamp01(value)
      targetRef.current = to
      if (!animate || revealDuration <= 0) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = 0
        revealRef.current = to
        root.style.setProperty('--gradual-blur-reveal', to.toFixed(3))
        return
      }
      if (frameRef.current) return // a tween is already running; it picks up the new target
      const startValue = revealRef.current
      // Paint the current value before the first frame is scheduled. Without
      // this the root keeps its CSS default (fully revealed) for one frame, so
      // a blur hidden at rest would flash on at mount.
      root.style.setProperty('--gradual-blur-reveal', startValue.toFixed(3))
      const startedAt = performance.now()
      const tick = (now: number) => {
        const t = Math.min((now - startedAt) / revealDuration, 1)
        const eased = 1 - Math.pow(1 - t, 3)
        const next = startValue + (targetRef.current - startValue) * eased
        revealRef.current = next
        root.style.setProperty('--gradual-blur-reveal', next.toFixed(3))
        if (t < 1) {
          frameRef.current = requestAnimationFrame(tick)
        } else {
          frameRef.current = 0
          // Another target may have arrived mid-tween (a fast direction change).
          if (Math.abs(targetRef.current - next) > 0.001) writeRevealRef.current(targetRef.current, true)
        }
      }
      frameRef.current = requestAnimationFrame(tick)
    }
    return () => {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = 0
    }
  }, [revealDuration])


  const revealMotion = usePrefersReducedMotion()

  /** Controlled reveal takes precedence over both scrollReveal and autoHide. */
  useIsomorphicLayoutEffect(() => {
    if (revealProp === undefined) return
    writeRevealRef.current(revealProp, !revealMotion)
  }, [revealProp, revealMotion])

  /**
   * Scroll-driven reveal. The offset is normalised over `revealDistance` so the
   * effect ramps in continuously instead of appearing at a threshold. `autoHide`
   * keeps its old meaning (show only once the edge has started scrolling) but
   * now feeds that same ramp, so enabling it no longer causes a pop.
   */
  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current
    if (!root || revealProp !== undefined) return undefined
    if (!scrollReveal && !autoHide) {
      writeRevealRef.current(1, false)
      return undefined
    }
    const scroller = findScroller(container, root, target, vertical)
    if (!scroller) return undefined
    const element = scroller instanceof Element ? scroller : null
    const distance = Math.max(revealDistance, 1)

    const update = () => {
      const page = document.documentElement
      const offset = element
        ? vertical
          ? element.scrollTop
          : element.scrollLeft
        : vertical
          ? window.scrollY
          : window.scrollX
      writeRevealRef.current(offset / distance, !revealMotion)
    }

    update()
    const source = element ?? window
    source.addEventListener('scroll', update, { passive: true })
    const observer = element && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    observer?.observe(element ?? root)
    return () => {
      source.removeEventListener('scroll', update)
      observer?.disconnect()
      cancelAnimationFrame(frameRef.current)
      frameRef.current = 0
    }
  }, [
    autoHide,
    scrollReveal,
    revealDistance,
    revealProp,
    revealMotion,
    container,
    target,
    vertical,
  ])

  /** Reduced motion bypass — mid-flight changes only, so it never pops at rest. */
  useEffect(() => {
    if (!revealMotion) return
    cancelAnimationFrame(frameRef.current)
    frameRef.current = 0
    rootRef.current?.style.setProperty('--gradual-blur-reveal', targetRef.current.toFixed(3))
  }, [revealMotion])

  /**
   * Hover response. The pointer softens the edge (strength > 1) or sharpens it
   * (strength < 1); 1 is a no-op and skips the listeners entirely. The value is
   * only written when the pointer actually crosses the edge, so a pointermove
   * anywhere in the app costs one bounds check per frame at most.
   *
   * `--gradual-blur-hover` multiplies the reveal rather than replacing it, so
   * hovering an edge that has not started revealing cannot pull it into view.
   */
  useEffect(() => {
    const root = rootRef.current
    if (!root || hoverIntensity === 1) return undefined
    let frame = 0
    let inside = false
    let point: { x: number; y: number } | null = null

    const check = () => {
      frame = 0
      if (!point) return
      const box = root.getBoundingClientRect()
      const now = point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom
      if (now === inside) return
      inside = now
      root.style.setProperty('--gradual-blur-hover', inside ? String(Math.max(hoverIntensity, 0)) : '1')
    }

    const onMove = (event: PointerEvent) => {
      point = { x: event.clientX, y: event.clientY }
      if (!frame) frame = requestAnimationFrame(check)
    }

    const onLeave = () => {
      point = null
      inside = false
      root.style.setProperty('--gradual-blur-hover', '1')
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      root.style.removeProperty('--gradual-blur-hover')
    }
  }, [hoverIntensity])

  const depth = toLength(vertical ? height : (width ?? height))
  const span = vertical && width != null ? toLength(width) : null

  const rounded = target !== 'page' && !span
  const corner = (a: Position, b: Position) => (rounded && (edge === a || edge === b) ? 'inherit' : undefined)

  const rootStyle: CSSProperties = {
    position: target === 'page' ? 'fixed' : 'absolute',
    zIndex,
    borderTopLeftRadius: corner('top', 'left'),
    borderTopRightRadius: corner('top', 'right'),
    borderBottomLeftRadius: corner('bottom', 'left'),
    borderBottomRightRadius: corner('bottom', 'right'),
    top: edge === 'bottom' ? undefined : 0,
    bottom: edge === 'top' ? undefined : 0,
    left: edge === 'right' ? undefined : 0,
    right: edge === 'left' ? undefined : 0,
    height: vertical ? depth : undefined,
    width: vertical ? (span ?? undefined) : depth,
    marginInline: span ? 'auto' : undefined,
    ...style,
  }

  return (
    <div ref={rootRef} className={`gradual-blur ${className}`.trim()} style={rootStyle} aria-hidden="true">
      {stack.steps.map((layer, index) => (
        <div key={index} style={layer} />
      ))}
      {stack.wash && <div style={stack.wash} />}
    </div>
  )
}

export default GradualBlur
