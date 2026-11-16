'use client'

import dynamic from 'next/dynamic'
import { forwardRef, useCallback, useState, type ButtonHTMLAttributes } from 'react'
import { motion as Motion, useReducedMotion } from 'framer-motion'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'

// WebGL only exists in the browser, and the shader source is the heaviest part
// of the feature, so it stays out of the dashboard's first load.
const StrandsCanvas = dynamic(() => import('./strands-canvas'), { ssr: false })

export type AssistantOrbState = 'idle' | 'open' | 'listening' | 'thinking'

/**
 * What the orb does in each state. `listening` is Strands' built-in speech-like
 * motion; the real microphone level replaces it when voice input lands.
 */
const ORB_MOTION: Record<AssistantOrbState, { energy: number; speed: number; listening: boolean }> = {
  idle: { energy: 0.4, speed: 0.6, listening: false },
  open: { energy: 0.65, speed: 1, listening: false },
  listening: { energy: 0.65, speed: 1, listening: true },
  thinking: { energy: 0.65, speed: 1.4, listening: true },
}

/** Shown when WebGL2 is unavailable: a still orb in the same colours. */
const FALLBACK_BACKGROUND =
  'radial-gradient(circle at 32% 28%, #ffe0b3 0%, #ffa24c 20%, #d95b56 42%, #3569fa 72%, #193d9b 100%)'

interface AssistantOrbProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  state: AssistantOrbState
}

/**
 * The assistant's launcher: a round button whose face is the Strands canvas.
 * It stays on screen while the panel is open, as the toggle and as the live
 * state display.
 */
export const AssistantOrb = forwardRef<HTMLButtonElement, AssistantOrbProps>(function AssistantOrb(
  { state, className, ...props },
  ref
) {
  const { resolvedTheme } = useTheme()
  const [unavailable, setUnavailable] = useState(false)
  const showFallback = useCallback(() => setUnavailable(true), [])
  const motion = ORB_MOTION[state]
  const reducedMotion = useReducedMotion()
  const active = state === 'thinking' || state === 'listening'

  return (
    <button
      ref={ref}
      type="button"
      data-orb-state={state}
      className={cn(
        'pointer-events-auto relative size-14 shrink-0 rounded-full shadow-[var(--glass-shadow)] outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        className
      )}
      {...props}
    >
      <Motion.span
        aria-hidden
        className="absolute inset-0 rounded-full"
        animate={!reducedMotion && active ? { scale: [1, 1.16, 1] } : { scale: 1 }}
        transition={!reducedMotion && active ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
      >
      {unavailable ? (
        <span
          aria-hidden
          data-assistant-orb-fallback
          className="absolute inset-0 rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18),inset_0_-6px_12px_rgb(0_0_0/0.25)]"
          style={{ background: FALLBACK_BACKGROUND }}
        />
      ) : (
        // Strands draws its sphere at 84% of the canvas, so the canvas is a
        // little larger than the button and the sphere lands on its edge.
        <span aria-hidden className="absolute -inset-1.5">
          <StrandsCanvas
            energy={motion.energy}
            speed={motion.speed}
            listening={motion.listening}
            lightMode={resolvedTheme !== 'dark'}
            onUnavailable={showFallback}
          />
        </span>
      )}
      </Motion.span>
    </button>
  )
})
