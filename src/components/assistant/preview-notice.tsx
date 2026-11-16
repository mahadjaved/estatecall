import type { ReactNode } from 'react'
import { FlaskConical } from 'lucide-react'

/**
 * Phase 1 only: one line at the top of each tab saying what is not real yet.
 * Remove it together with `preview.ts` once the engine and the real switches
 * are in.
 */
export function PreviewNotice({ children }: { children: ReactNode }) {
  return (
    <p className="flex shrink-0 items-start gap-1.5 rounded-lg bg-muted px-2.5 py-1.5 text-[11px] leading-4 text-muted-foreground">
      <FlaskConical aria-hidden className="mt-px size-3 shrink-0" />
      <span>
        <span className="font-medium text-foreground">Preview.</span> {children}
      </span>
    </p>
  )
}
