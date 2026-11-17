'use client'

import { motion } from 'framer-motion'
import { CircleStop, Mic } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAssistantStore } from '@/store/assistant'
import { PendingNotice } from './pending-notice'

/** Bar heights in px, from tabs-10. */
const WAVE_BARS = [
  12, 8, 4, 20, 8, 20, 8, 8, 12, 8, 24, 8, 20, 28, 20, 32, 24, 8, 12, 8, 8, 20,
  8, 20, 8, 8, 12, 20, 12, 20, 28, 8, 28, 12, 20, 20, 12, 8, 4, 20, 8, 20, 8, 8,
  12, 12, 8, 4, 20, 8, 20, 8, 8, 12, 8, 24, 8, 28, 32, 24, 8, 12, 8, 8, 20, 8,
  20, 8, 12, 20, 12, 20, 28, 8, 28, 12, 20, 20, 12, 4, 20, 8, 20, 8, 8, 12,
]

const waveBarVariants = {
  recording: (index: number) => ({
    scaleY: [0.55, 1, 0.55],
    transition: {
      duration: 1.1,
      repeat: Infinity,
      ease: 'easeInOut' as const,
      delay: index * 0.015,
    },
  }),
  idle: {
    scaleY: 0.3,
    transition: { duration: 0.3, ease: 'easeOut' as const },
  },
}

/**
 * The Voice tab. In this phase Start and Stop only drive the waveform and the
 * orb; the microphone, the input level and speech recognition arrive with the
 * voice phase (phase 4), and the bars will then follow the real input level.
 */
export function VoicePanel() {
  const listening = useAssistantStore((state) => state.listening)
  const setListening = useAssistantStore((state) => state.setListening)

  return (
    <motion.div
      key="voice"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="flex h-full min-h-0 w-full flex-col gap-3 p-5"
    >
      <PendingNotice>
        The microphone and speech recognition arrive with the voice phase — for now Start only shows
        the motion.
      </PendingNotice>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
        {/* A fixed 2.5rem rather than `h-10`: compact mode shrinks `.h-10`
            inside dialogs, which would clip the taller bars. */}
        <div className="flex h-[2.5rem] w-full items-center justify-center rounded-lg bg-muted px-3">
          <div aria-hidden className="flex w-full items-center justify-center gap-px overflow-hidden">
            {WAVE_BARS.map((height, index) => (
              <motion.span
                key={index}
                custom={index}
                variants={waveBarVariants}
                initial={false}
                animate={listening ? 'recording' : 'idle'}
                className="w-0.5 shrink-0 rounded-full bg-muted-foreground/80"
                style={{ height, originY: 0.5 }}
              />
            ))}
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => setListening(!listening)}
          aria-pressed={listening}
          aria-label={listening ? 'Stop voice input' : 'Start voice input'}
          data-assistant-autofocus
          className="h-7 gap-1.5 rounded-full px-3 text-xs hover:bg-primary/80 [&_svg]:size-3"
        >
          {listening ? <CircleStop /> : <Mic />}
          <span>{listening ? 'Stop' : 'Start'}</span>
        </Button>

        <p aria-live="polite" className="text-center text-xs leading-5 text-muted-foreground">
          {listening ? 'Listening…' : 'Press Start and say what you need.'}
        </p>
      </div>
    </motion.div>
  )
}
