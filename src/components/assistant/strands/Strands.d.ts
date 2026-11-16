import type { CSSProperties, JSX } from 'react'

/**
 * Typed props for the vendored React Bits `Strands` component.
 *
 * `Strands.jsx` and `Strands.css` are the upstream JS + CSS variant, kept
 * byte-for-byte (see third_party/react-bits-NOTICE.md), so the types live here
 * instead of in the source. Defaults are the ones in `Strands.jsx`.
 */
export interface StrandsProps {
  /** Up to 8 hex colours, sampled along the strands. */
  colors?: string[]
  /** Number of ridges, 1 to 3. Default 3. */
  count?: number
  /** Animation speed multiplier. Default 1. */
  speed?: number
  amplitude?: number
  waviness?: number
  thickness?: number
  glow?: number
  taper?: number
  spread?: number
  /** Hue rotation in turns, 0 to 1. Default 0. */
  hueShift?: number
  intensity?: number
  saturation?: number
  opacity?: number
  scale?: number
  /** Draw the glass sphere around the strands. Default true. */
  glass?: boolean
  refraction?: number
  dispersion?: number
  /** Sphere size multiplier; at 1 the sphere spans 84% of the shorter side. */
  glassSize?: number
  rim?: number
  /** Baseline activity, 0 to 1. Default 0.65. */
  energy?: number
  /** Built-in simulated speech motion. Default false. */
  listening?: boolean
  /** Live input level, 0 to 1. When it is a number it replaces `listening`. */
  level?: number
  /** Lean towards the pointer. Default true. */
  interactive?: boolean
  /** Pulse on pointer down. Default true. */
  clickPulse?: boolean
  /** Fade and grow in on first paint. Default true. */
  intro?: boolean
  /** Render for a light background. Default false. */
  lightMode?: boolean
  /** Upper bound for the canvas pixel ratio. Default 2. */
  maxDevicePixelRatio?: number
  className?: string
  style?: CSSProperties
}

/**
 * A WebGL2 canvas that fills its parent. It renders nothing when WebGL2 is
 * unavailable, pauses while offscreen or in a hidden tab, and honours
 * `prefers-reduced-motion`.
 */
export default function Strands(props: StrandsProps): JSX.Element
