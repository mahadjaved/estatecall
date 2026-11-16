'use client'

import { useEffect, useRef } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AudioLines, MessageCircle, Settings, X, type LucideIcon } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAssistantStore, type AssistantTab } from '@/store/assistant'
import { cn } from '@/lib/utils'
import { ChatPanel } from './chat-panel'
import { SettingsPanel } from './settings-panel'
import { VoicePanel } from './voice-panel'

const TABS: Array<{ value: AssistantTab; label: string; icon: LucideIcon; ownerOnly?: boolean }> = [
  { value: 'chat', label: 'Chat', icon: MessageCircle },
  { value: 'voice', label: 'Voice', icon: AudioLines },
  { value: 'settings', label: 'Settings', icon: Settings, ownerOnly: true },
]

/** The blur-fade: opacity, a 12px blur, a small scale and a 12px rise, from the orb's corner. */
const BLUR_FADE = {
  hidden: { opacity: 0, y: 12, scale: 0.96, filter: 'blur(12px)' },
  // `filter: none` at rest, so the panel is not left on a filtered layer
  // (which softens text) once it has arrived.
  visible: { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } },
}
/** With reduced motion the panel only fades. */
const PLAIN_FADE = {
  hidden: { opacity: 0 },
  visible: { opacity: 1 },
}

/** Floating surfaces share the dashboard's soft drop shadow and a hairline edge. */
const FLOATING_SURFACE = 'bg-muted shadow-[var(--glass-shadow)] ring-1 ring-border'

interface AssistantPanelProps {
  id: string
  /** The workspace owner also gets the Settings tab. */
  isOwner: boolean
  /** Changes every time the panel is opened, including a reopen during its exit animation. */
  openCount: number
  onClose: () => void
}

/**
 * The menu the orb opens: the tabs-10 pill bar above a card that holds the
 * active tab. It is a non-modal dialog; the page behind stays usable.
 */
export default function AssistantPanel({ id, isOwner, openCount, onClose }: AssistantPanelProps) {
  const reducedMotion = useReducedMotion()
  const storedTab = useAssistantStore((state) => state.tab)
  const setTab = useAssistantStore((state) => state.setTab)
  const panelRef = useRef<HTMLDivElement>(null)

  const tabs = TABS.filter((item) => !item.ownerOnly || isOwner)
  // Settings can only ever be shown to the owner, whatever the stored tab says.
  const tab = tabs.some((item) => item.value === storedTab) ? storedTab : 'chat'

  // Opening moves focus into the panel: to the tab's main control, or to the
  // panel itself on touch screens, where focusing the field would raise the
  // keyboard over the panel before anything was read.
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    const control = touch ? null : panel.querySelector<HTMLElement>('[data-assistant-autofocus]')
    ;(control ?? panel).focus({ preventScroll: true })
  }, [openCount])

  const variants = reducedMotion ? PLAIN_FADE : BLUR_FADE

  return (
    <motion.div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-label="Assistant"
      tabIndex={-1}
      variants={variants}
      initial="hidden"
      animate="visible"
      exit="hidden"
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      style={{ originX: 1, originY: 1 }}
      className="pointer-events-auto flex max-h-[calc(100dvh-var(--assistant-bottom)-5.25rem)] w-[min(23rem,calc(100vw-2rem))] flex-col outline-none"
    >
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as AssistantTab)}
        className="flex min-h-0 flex-1 flex-col gap-2.5"
      >
        <div className="flex shrink-0 items-center gap-2">
          <TabsList
            className={cn(
              'flex h-auto w-full flex-1 items-center justify-between gap-1 rounded-full p-1',
              FLOATING_SURFACE
            )}
          >
            {tabs.map(({ value, label, icon: Icon }) => {
              const isActive = tab === value
              return (
                <TabsTrigger
                  key={value}
                  value={value}
                  aria-label={label}
                  title={label}
                  className={cn(
                    'flex flex-1 cursor-pointer items-center justify-center rounded-full border-none py-1.5 text-sm font-medium text-muted-foreground transition-all duration-300 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs',
                    isActive ? 'px-4' : 'px-3'
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  <AnimatePresence initial={false}>
                    {isActive && (
                      <motion.span
                        initial={{ width: 0, opacity: 0, marginLeft: 0 }}
                        animate={{ width: 'auto', opacity: 1, marginLeft: 6 }}
                        exit={{ width: 0, opacity: 0, marginLeft: 0 }}
                        transition={{ duration: 0.2, ease: 'easeInOut' }}
                        className="inline-block overflow-hidden whitespace-nowrap text-sm font-medium"
                      >
                        {label}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </TabsTrigger>
              )
            })}
          </TabsList>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              FLOATING_SURFACE
            )}
          >
            <X className="size-4" />
          </button>
        </div>

        {/* One height for every tab, so the bar above does not move when the
            tab changes; it gives way on short screens. */}
        <TabsContent
          value={tab}
          className="mt-0 flex h-[26rem] min-h-0 shrink flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--glass-shadow)]"
        >
          <AnimatePresence mode="wait" initial={false}>
            {tab === 'chat' && <ChatPanel key="chat" />}
            {tab === 'voice' && <VoicePanel key="voice" />}
            {tab === 'settings' && <SettingsPanel key="settings" />}
          </AnimatePresence>
        </TabsContent>
      </Tabs>
    </motion.div>
  )
}
