'use client'

import { Fragment, memo, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowUp, Loader2, Mic } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupInput } from '@/components/ui/input-group'
import { useAssistant } from '@/hooks/use-assistant'
import { useBusinessAccess } from '@/hooks/use-business-access'
import type { AssistantMessage } from '@/store/assistant'
import {
  Bubble,
  BubbleContent,
  Marker,
  MarkerContent,
  Message,
  MessageContent,
  MessageGroup,
} from './message-primitives'
import { PreviewNotice } from './preview-notice'

/** A long reply still finishes appearing in about this long. */
const REVEAL_BUDGET_SECONDS = 1.6
const REVEAL_STAGGER_SECONDS = 0.08

const wordVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.15, ease: 'easeOut' as const } },
}

/** The tabs-10 reply effect: the answer fades in one word after another. */
function RevealedText({ text, animate }: { text: string; animate: boolean }) {
  if (!animate) return <>{text}</>

  const words = text.split(' ')
  const stagger = Math.min(REVEAL_STAGGER_SECONDS, REVEAL_BUDGET_SECONDS / words.length)

  return (
    <motion.span
      variants={{ hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: stagger } } }}
      initial="hidden"
      animate="visible"
      className="inline"
    >
      {words.map((word, index) => (
        <Fragment key={index}>
          <motion.span variants={wordVariants} className="inline-block">
            {word}
          </motion.span>{' '}
        </Fragment>
      ))}
    </motion.span>
  )
}

function ThinkingMarker({ still }: { still: boolean }) {
  return (
    <Marker className="flex items-center gap-2 py-1.5">
      <Loader2 className="size-3 animate-spin text-muted-foreground" />
      <MarkerContent>
        {still ? (
          <span className="text-sm font-medium text-muted-foreground">Thinking…</span>
        ) : (
          <motion.span
            className="bg-clip-text text-sm font-medium text-transparent"
            style={{
              backgroundImage:
                'linear-gradient(90deg, hsl(var(--muted-foreground)) 40%, hsl(var(--foreground)) 50%, hsl(var(--muted-foreground)) 60%)',
              backgroundSize: '200% 100%',
              WebkitBackgroundClip: 'text',
            }}
            animate={{ backgroundPosition: ['150% 0', '-50% 0'] }}
            transition={{ duration: 1.3, repeat: Infinity, ease: 'linear' }}
          >
            Thinking…
          </motion.span>
        )}
      </MarkerContent>
    </Marker>
  )
}

function ThreadMessage({ message, reveal }: { message: AssistantMessage; reveal: boolean }) {
  if (message.role === 'user') {
    return (
      <Message align="end">
        <MessageContent>
          {/* A pill for one line, a rounded block once the text wraps. */}
          <Bubble variant="muted" className="rounded-[1.25rem]">
            <BubbleContent className="px-3 py-1.5 text-sm text-foreground [overflow-wrap:anywhere]">
              {message.via === 'voice' && (
                <Mic
                  aria-label="Spoken"
                  className="mr-1.5 inline size-3 align-[-1px] text-muted-foreground"
                />
              )}
              {message.text}
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    )
  }

  return (
    <div className="w-full px-3">
      <Message align="start">
        <MessageContent className="max-w-full">
          <Bubble variant="ghost" className="max-w-full">
            <BubbleContent className="p-0 text-sm leading-5 text-foreground [overflow-wrap:anywhere]">
              <RevealedText text={message.text} animate={reveal} />
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </div>
  )
}

/**
 * The composer's field. The shared focus ring (2px with an offset) is too heavy
 * for a field that is focused every time the panel opens, so here focus shows
 * as the border taking the ring colour inside a soft halo.
 */
const COMPOSER_CLASS = [
  'flex h-auto w-full shrink-0 items-center justify-between gap-3 rounded-full border-border bg-card px-3.5 py-2.5 shadow-xs',
  'has-[[data-slot=input-group-control]:focus-visible]:border-ring',
  'has-[[data-slot=input-group-control]:focus-visible]:ring-[3px]',
  'has-[[data-slot=input-group-control]:focus-visible]:ring-ring/20',
  'has-[[data-slot=input-group-control]:focus-visible]:ring-offset-0',
].join(' ')

interface ChatInputProps {
  onSend: (value: string) => void
  busy: boolean
}

const ChatInput = memo(function ChatInput({ onSend, busy }: ChatInputProps) {
  const [input, setInput] = useState('')

  const handleSend = () => {
    const trimmed = input.trim()
    if (!trimmed || busy) return
    onSend(trimmed)
    setInput('')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter also confirms an IME composition; that is not a send.
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      handleSend()
    }
  }

  return (
    <InputGroup className={COMPOSER_CLASS}>
      <InputGroupInput
        value={input}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="How can I help you today?"
        aria-label="Message the assistant"
        autoComplete="off"
        enterKeyHint="send"
        data-assistant-autofocus
        // 16px on phones keeps iOS from zooming the page when the field is focused.
        className="h-auto w-full p-0 text-base text-foreground placeholder:text-muted-foreground md:text-xs"
      />
      <Button
        type="button"
        onClick={handleSend}
        disabled={!input.trim() || busy}
        aria-label="Send message"
        className="size-6 shrink-0 rounded-full p-0 hover:bg-primary/80 [&_svg]:size-3.5"
      >
        {busy ? <Loader2 className="animate-spin" /> : <ArrowUp />}
      </Button>
    </InputGroup>
  )
})

/** Example commands for the empty state, limited to what this user may do. */
function useSuggestions(): string[] {
  const { can, isOwner } = useBusinessAccess()
  return [
    { text: 'Turn on compact mode', show: true },
    { text: 'Create a lead called Sarah', show: can('clients', 'full') },
    { text: "Show today's viewings", show: can('viewings') },
    { text: 'Give a team member access to the AI Agent page', show: isOwner },
  ]
    .filter((suggestion) => suggestion.show)
    .map((suggestion) => suggestion.text)
}

export function ChatPanel() {
  const { messages, thinking, send } = useAssistant()
  const reducedMotion = useReducedMotion() ?? false
  const suggestions = useSuggestions()
  const scrollRef = useRef<HTMLDivElement>(null)

  // Replies that were already in the thread when this panel mounted (it was
  // reopened, or the tab was switched back) are shown as they are. Only a
  // reply that arrives while the thread is on screen is revealed word by word.
  const [alreadyShown] = useState(() => new Set(messages.map((message) => message.id)))

  useEffect(() => {
    const thread = scrollRef.current
    if (thread) thread.scrollTop = thread.scrollHeight
  }, [messages.length, thinking])

  const empty = messages.length === 0 && !thinking

  return (
    <motion.div
      key="chat"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="flex h-full min-h-0 w-full flex-col gap-3 p-5"
    >
      <PreviewNotice>Replies are real now; changes to your data still need the confirmation box (next phase).</PreviewNotice>

      <div
        ref={scrollRef}
        role="log"
        aria-label="Conversation"
        className="-mx-5 flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-1"
      >
        {empty ? (
          <div className="my-auto flex flex-col gap-3">
            <div>
              <p className="text-sm font-medium text-foreground">What can I do for you?</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Tell me a task and I&apos;ll carry it out. Anything that changes data waits for your
                confirmation.
              </p>
            </div>
            <div className="flex flex-col items-start gap-1.5">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => send(suggestion)}
                  className="rounded-full border border-border px-3 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          // `mt-auto` keeps a short thread next to the composer; once it
          // overflows, the margin collapses and the thread scrolls normally.
          <MessageGroup className="mt-auto w-full gap-4">
            {messages.map((message) => (
              <motion.div
                key={message.id}
                initial={alreadyShown.has(message.id) ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="flex w-full"
              >
                <ThreadMessage
                  message={message}
                  reveal={
                    message.role === 'assistant' && !reducedMotion && !alreadyShown.has(message.id)
                  }
                />
              </motion.div>
            ))}
            {/* No exit animation: the reply takes the marker's place at once. */}
            {thinking && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="w-full px-3">
                <ThinkingMarker still={reducedMotion} />
              </motion.div>
            )}
          </MessageGroup>
        )}
      </div>

      <ChatInput onSend={send} busy={thinking} />
    </motion.div>
  )
}
