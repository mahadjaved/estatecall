'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AnimatePresence, MotionConfig } from 'framer-motion'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAssistantAccess } from '@/hooks/use-assistant-access'
import { useAssistantStore } from '@/store/assistant'
import { cn } from '@/lib/utils'

// The panel is only needed once the trigger is used, so it loads on demand (and
// is warmed up as soon as the pointer or focus reaches the trigger).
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
 * Whether a click on the trigger would reach it. It would not while something
 * modal is laid over the page: a dialog, a confirmation, the phone navigation.
 */
function isReachable(trigger: HTMLElement | null): boolean {
  if (!trigger) return false
  const box = trigger.getBoundingClientRect()
  const topmost = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return topmost !== null && trigger.contains(topmost)
}

export function AssistantWidget() {
  const { available, isOwner } = useAssistantAccess()
  if (!available) return null
  return <AssistantLauncher isOwner={isOwner} />
}

function AssistantLauncher({ isOwner }: { isOwner: boolean }) {
  const open = useAssistantStore((state) => state.open)
  const thinking = useAssistantStore((state) => state.thinking)
  const listening = useAssistantStore((state) => state.listening)
  const setOpen = useAssistantStore((state) => state.setOpen)

  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  /** What had focus when the panel opened, so closing can hand it back. */
  const returnFocusRef = useRef<HTMLElement | null>(null)
  /** Set while the trigger holds focus it was handed, so that does not raise its tooltip. */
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
        if (isReachable(triggerRef.current)) {
          event.preventDefault()
          state.setOpen(!state.open)
        }
        return
      }
      if (
        event.key === 'Escape' &&
        state.open &&
        (rootRef.current?.contains(document.activeElement) || document.activeElement === triggerRef.current)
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
  // otherwise to the trigger — unless the user had already moved on to something
  // outside the assistant.
  useEffect(() => {
    if (open) {
      setOpenCount((count) => count + 1)
      return
    }
    const active = document.activeElement
    if (!rootRef.current?.contains(active) || active === triggerRef.current) return
    const previous = returnFocusRef.current
    const target = previous?.isConnected ? previous : triggerRef.current
    quietFocusRef.current = target === triggerRef.current
    target?.focus({ preventScroll: true })
  }, [open])

  return (
    <MotionConfig reducedMotion="user">
      <Tooltip
        open={hint && !open}
        onOpenChange={(next) => setHint(next && !quietFocusRef.current)}
      >
        <TooltipTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="outline"
            size="icon"
            className={cn('glass-pill relative size-9 shrink-0 rounded-full', open && 'text-primary')}
            aria-label="AI assistant"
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
          >
            <Sparkles />
            {(thinking || listening) && <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent className="flex items-center gap-2 text-xs">
          AI assistant
          <kbd className="rounded border border-border bg-muted px-1 py-px font-sans text-[10px] font-medium text-muted-foreground">
            {modifier} J
          </kbd>
        </TooltipContent>
      </Tooltip>

      {typeof document !== 'undefined' && createPortal(
        <div ref={rootRef} data-assistant-root className="pointer-events-none fixed right-4 top-14 z-40 lg:right-8">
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
        </div>,
        document.body
      )}
    </MotionConfig>
  )
}
