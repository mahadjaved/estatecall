'use client'

/**
 * Live validation panel.
 *
 * Ported from wacrm's `src/components/flows/validation-panel.tsx`.
 *
 * Rendered once in the editor shell so it covers both views. Clicking
 * an issue calls `focusNode`, which the list and canvas each subscribe
 * to — the list scrolls and flashes the row, the canvas pans to the
 * node. That's why the focus signal lives in the editor context rather
 * than in either view.
 *
 * Errors block activation; warnings (an unreachable node, say) don't,
 * because a node parked off to one side while you build is normal.
 */

import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import { useFlowEditor } from './flow-editor-state'
import { cn } from '@/lib/utils'

export function ValidationPanel() {
  const { issues, focusNode, state } = useFlowEditor()

  const errors = issues.filter((i) => i.severity === 'error')
  const warnings = issues.filter((i) => i.severity === 'warning')

  if (issues.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
          This flow is ready to go live.
        </p>
      </div>
    )
  }

  const label = (scope: string) =>
    scope === 'flow' ? 'Flow' : scope === 'trigger' ? 'Trigger' : scope

  return (
    <div className="space-y-2">
      {errors.length > 0 && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <div className="mb-2 flex items-center gap-2">
            <XCircle className="h-4 w-4 text-destructive" />
            <p className="text-xs font-semibold text-destructive">
              {errors.length} {errors.length === 1 ? 'issue blocks' : 'issues block'} activation
            </p>
          </div>
          <ul className="space-y-1">
            {errors.map((issue, i) => (
              <IssueRow
                key={`${issue.scope}-${issue.path}-${i}`}
                label={label(issue.scope)}
                message={issue.message}
                clickable={state.nodes.some((n) => n.node_key === issue.scope)}
                onClick={() => focusNode(issue.scope)}
              />
            ))}
          </ul>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
          <div className="mb-2 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              {warnings.length} {warnings.length === 1 ? 'warning' : 'warnings'}
            </p>
          </div>
          <ul className="space-y-1">
            {warnings.map((issue, i) => (
              <IssueRow
                key={`${issue.scope}-${issue.path}-${i}`}
                label={label(issue.scope)}
                message={issue.message}
                clickable={state.nodes.some((n) => n.node_key === issue.scope)}
                onClick={() => focusNode(issue.scope)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function IssueRow({
  label,
  message,
  clickable,
  onClick,
}: {
  label: string
  message: string
  clickable: boolean
  onClick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={clickable ? onClick : undefined}
        disabled={!clickable}
        className={cn(
          'w-full rounded px-1.5 py-1 text-left text-xs transition-colors',
          clickable ? 'cursor-pointer hover:bg-muted' : 'cursor-default'
        )}
      >
        <span className="font-mono font-medium text-muted-foreground">{label}</span>
        <span className="mx-1.5 text-muted-foreground">·</span>
        <span>{message}</span>
      </button>
    </li>
  )
}
