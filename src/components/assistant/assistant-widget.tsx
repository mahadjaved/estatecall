'use client'

import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, MotionConfig } from 'framer-motion'
import { useIsMobile } from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAssistantAccess } from '@/hooks/use-assistant-access'
import { useDockMode } from '@/hooks/use-dock-mode'
import { useAssistantStore } from '@/store/assistant'
import { cn } from '@/lib/utils'
import { AssistantOrb, type AssistantOrbState } from './assistant-orb'
import { registerAssistantNavigator } from './client-effects'
import { anchorBottomRem, getAssistantAnchor } from './placement'
import { useOrbPosition } from './use-orb-position'

// The panel is only needed once the orb is used, so it loads on demand (and
// is warmed up as soon as the pointer or focus reaches the orb).
const loadPanel = () => import('./assistant-panel')
const AssistantPanel = dynamic(loadPanel, { ssr: false })

const PANEL_ID = 'assistant-panel'

function isShortcut(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    // Browsers also send keydown events with no `key` at all (autofill does),
    // so it cannot be trusted to be a string.
    typeof event.key === 'string' &&
    event.key.toLowerCase() === 'j'
  )
}

/**
 * Whether a click on the orb would reach it. It would not while something
 * modal is laid over the page: a dialog, a confirmation, the phone navigation.
 */
function isReachable(orb: HTMLElement | null): boolean {
  if (!orb) return false
  const box = orb.getBoundingClientRect()
  const topmost = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return topmost !== null && orb.contains(topmost)
}

/**
 * The in-app assistant: an orb in the bottom-right corner of every dashboard
 * page, and the panel it opens. Mounted once in the dashboard layout.
 */
export function AssistantWidget() {
  const { available, isOwner } = useAssistantAccess()
  if (!available) return null
  return <AssistantLauncher isOwner={isOwner} />
}

function AssistantLauncher({ isOwner }: { isOwner: boolean }) {
  const dock = useDockMode()
  // The send hook is outside React, so the router registers here for
  // the assistant's `navigate` effects (section 5.4).
  const router = useRouter()
  useEffect(() => registerAssistantNavigator((href) => router.push(href)), [router])
  // Phones get a floating navigation button in this corner instead of a sidebar.
  const navButton = useIsMobile() && !dock
  const open = useAssistantStore((state) => state.open)
  const thinking = useAssistantStore((state) => state.thinking)
  const listening = useAssistantStore((state) => state.listening)
  const setOpen = useAssistantStore((state) => state.setOpen)

  const rootRef = useRef<HTMLDivElement>(null)
  const orbRef = useRef<HTMLButtonElement>(null)
  /** What had focus when the panel opened, so closing can hand it back. */
  const returnFocusRef = useRef<HTMLElement | null>(null)
  /** Set while the orb holds focus it was handed, so that does not raise its tooltip. */
  const quietFocusRef = useRef(false)
  const [openCount, setOpenCount] = useState(0)
  const [hint, setHint] = useState(false)
  const [modifier, setModifier] = useState('Ctrl')

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setModifier('⌘')
  }, [])

  // Ctrl/⌘ + J toggles the panel from anywhere. Esc closes it, but only while
  // focus is inside the assistant, so it never swallows an Esc meant for the
  // page behind.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const state = useAssistantStore.getState()
      if (isShortcut(event)) {
        event.preventDefault()
        // The shortcut does what a click on the orb would. Under a dialog it
        // does nothing, rather than opening the panel where it cannot be used.
        if (isReachable(orbRef.current)) state.setOpen(!state.open)
        return
      }
      if (
        event.key === 'Escape' &&
        state.open &&
        rootRef.current?.contains(document.activeElement)
      ) {
        state.setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Focus follows the panel. Opening remembers where focus was. That is read
  // from the store the moment `open` flips, not in an effect: the panel takes
  // focus in its own effect, which runs before any effect here could look.
  useEffect(
    () =>
      useAssistantStore.subscribe((state, previous) => {
        if (!state.open || previous.open) return
        const active = document.activeElement
        returnFocusRef.current =
          active instanceof HTMLElement &&
          active !== document.body &&
          !rootRef.current?.contains(active)
            ? active
            : null
      }),
    []
  )

  // Closing hands focus back, to that element if it is still on the page and
  // otherwise to the orb — unless the user had already moved on to something
  // outside the assistant.
  useEffect(() => {
    if (open) {
      setOpenCount((count) => count + 1)
      return
    }
    const active = document.activeElement
    if (!rootRef.current?.contains(active) || active === orbRef.current) return
    const previous = returnFocusRef.current
    const target = previous?.isConnected ? previous : orbRef.current
    quietFocusRef.current = target === orbRef.current
    target?.focus({ preventScroll: true })
  }, [open])

  // The orb rests at its anchor unless the page has a control row there, in
  // which case it sits just above that row.
  const anchor = getAssistantAnchor({ dock, navButton })
  const measuredBottom = useOrbPosition(orbRef, anchor)
  // The fallback mirrors the measured answer (same base) so the orb does not
  // slide from the worst case to the corner when the first measurement lands.
  const bottom = measuredBottom === null ? `${anchorBottomRem(anchor)}rem` : `${measuredBottom}px`
  const orbState: AssistantOrbState = thinking
    ? 'thinking'
    : listening
      ? 'listening'
      : open
        ? 'open'
        : 'idle'

  return (
    // Transform animations inside the assistant stop for people who ask their
    // system for reduced motion; fades stay.
    <MotionConfig reducedMotion="user">
      <div
        ref={rootRef}
        data-assistant-root
        // Below dialogs, sheets and the phone navigation button (z-50); above
        // the dock (z-30) and the page.
        // `--assistant-bottom` is also what the panel sizes itself against on
        // short screens.
        className="pointer-events-none fixed bottom-[var(--assistant-bottom)] right-4 z-40 flex flex-col items-end gap-3 transition-[bottom] duration-200 ease-out motion-reduce:transition-none lg:right-6"
        style={{ '--assistant-bottom': bottom } as CSSProperties}
      >
        <AnimatePresence>
          {open && (
            <AssistantPanel
              key="panel"
              id={PANEL_ID}
              isOwner={isOwner}
              openCount={openCount}
              onClose={() => setOpen(false)}
            />
          )}
        </AnimatePresence>

        <Tooltip
          open={hint && !open}
          onOpenChange={(next) => setHint(next && !quietFocusRef.current)}
        >
          <TooltipTrigger asChild>
            <AssistantOrb
              ref={orbRef}
              state={orbState}
              aria-label="Assistant"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls={open ? PANEL_ID : undefined}
              onClick={() => setOpen(!open)}
              onPointerEnter={() => {
                quietFocusRef.current = false
                void loadPanel()
              }}
              onFocus={() => void loadPanel()}
              onBlur={() => {
                quietFocusRef.current = false
              }}
              // Centred over the phone navigation button, which is 0.5rem narrower.
              className={cn(navButton && 'mr-1')}
            />
          </TooltipTrigger>
          <TooltipContent side="left" sideOffset={10} className="flex items-center gap-2 text-xs">
            Assistant
            <kbd className="rounded border border-border bg-muted px-1 py-px font-sans text-[10px] font-medium text-muted-foreground">
              {modifier} J
            </kbd>
          </TooltipContent>
        </Tooltip>
      </div>
    </MotionConfig>
  )
}
