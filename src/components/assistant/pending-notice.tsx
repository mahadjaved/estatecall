import type { ReactNode } from 'react'
import { FlaskConical } from 'lucide-react'

/**
 * One line at the top of a tab saying what is not real yet. The chat tab no
 * longer needs it (the engine landed in phase 2); the Voice tab keeps it
 * until voice lands and the Settings tab until the real switches land —
 * remove it together with `preview.ts` then.
 */
export function PendingNotice({ children }: { children: ReactNode }) {
  return (
    <p className="flex shrink-0 items-start gap-1.5 rounded-lg bg-muted px-2.5 py-1.5 text-[11px] leading-4 text-muted-foreground">
      <FlaskConical aria-hidden className="mt-px size-3 shrink-0" />
      <span>
        <span className="font-medium text-foreground">Not yet.</span> {children}
      </span>
    </p>
  )
}
