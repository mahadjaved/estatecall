'use client'

import { useEffect, useRef } from 'react'
import Strands, { type StrandsProps } from './strands/Strands'

interface StrandsCanvasProps extends StrandsProps {
  /** Called when Strands could not draw: no WebGL2, or its shader did not compile. */
  onUnavailable: () => void
}

/**
 * The lazily loaded half of the orb: the Strands canvas plus a check that it
 * actually drew. Strands renders an empty <div> when WebGL2 is missing, so the
 * launcher needs to be told to show its static fallback instead.
 */
export default function StrandsCanvas({ onUnavailable, ...props }: StrandsCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Strands appends its <canvas> in its own effect, and a child's effects run
    // before its parent's. If there is no canvas by now, there will not be one.
    if (!hostRef.current?.querySelector('canvas')) onUnavailable()
  }, [onUnavailable])

  return (
    <div ref={hostRef} className="absolute inset-0">
      <Strands {...props} />
    </div>
  )
}
