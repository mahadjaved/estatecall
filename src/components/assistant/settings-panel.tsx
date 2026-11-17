'use client'

import { useId, useState } from 'react'
import { motion } from 'framer-motion'
import { Sparkles, User } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { PREVIEW_MEMBERS } from './preview'
import { PendingNotice } from './pending-notice'

/**
 * The shared Switch has one size. These classes bring it down to the small
 * switch tabs-10 uses, without touching the shared component.
 */
const SMALL_SWITCH =
  'h-5 w-9 [&>span]:size-4 [&>span]:data-[state=checked]:translate-x-4'

function everyoneCaption(everyone: boolean, enabledCount: number, total: number): string {
  if (!everyone) return 'Off for everyone, including you'
  if (total === 0) return 'On for you'
  const people = `team member${total === 1 ? '' : 's'}`
  return enabledCount === total
    ? `On for you and ${total} ${people}`
    : `On for you and ${enabledCount} of ${total} ${people}`
}

/**
 * The owner's tab: who has the assistant.
 *
 * In this phase the people are samples and nothing is saved. The real switches
 * (one for everyone, one per invited member, stored by the server) replace the
 * local state in the phase that adds /api/assistant/settings.
 */
export function SettingsPanel() {
  const everyoneId = useId()
  const [everyone, setEveryone] = useState(true)
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(PREVIEW_MEMBERS.map((member) => [member.id, true]))
  )
  const enabledCount = PREVIEW_MEMBERS.filter((member) => enabled[member.id]).length

  return (
    <motion.div
      key="settings"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="flex h-full min-h-0 w-full flex-col gap-3 p-5"
    >
      <PendingNotice>
        These are sample people for now — the real switches are saved by the server in the
        confirmation phase.
      </PendingNotice>

      <div className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <label htmlFor={everyoneId} className="block text-xs font-medium text-foreground">
              Assistant for everyone
            </label>
            <p className="text-[11px] leading-4 text-muted-foreground">
              {everyoneCaption(everyone, enabledCount, PREVIEW_MEMBERS.length)}
            </p>
          </div>
        </div>
        <Switch
          id={everyoneId}
          checked={everyone}
          onCheckedChange={setEveryone}
          data-assistant-autofocus
          className={SMALL_SWITCH}
        />
      </div>

      <div className="h-px shrink-0 bg-border" />

      <p className="shrink-0 text-[11px] font-medium text-muted-foreground">Team members</p>

      {/* While "everyone" is off the rows are dimmed and locked but keep their
          values, so switching back on restores the previous picture. */}
      <ul className="-mx-5 flex min-h-0 flex-1 flex-col overflow-y-auto px-5">
        {PREVIEW_MEMBERS.map((member, index) => (
          <li key={member.id}>
            {index > 0 && <div className="h-px bg-border" />}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <div
                className={cn(
                  'flex min-w-0 items-center gap-2 transition-opacity',
                  !everyone && 'opacity-50'
                )}
              >
                <User aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">{member.name}</p>
                  <p className="truncate text-[11px] leading-4 text-muted-foreground">
                    {member.email}
                  </p>
                </div>
              </div>
              <Switch
                checked={enabled[member.id]}
                disabled={!everyone}
                onCheckedChange={(value) =>
                  setEnabled((current) => ({ ...current, [member.id]: value }))
                }
                aria-label={`Assistant for ${member.name}`}
                className={SMALL_SWITCH}
              />
            </div>
          </li>
        ))}
      </ul>
    </motion.div>
  )
}
