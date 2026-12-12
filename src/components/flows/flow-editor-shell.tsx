'use client'

/**
 * The flow editor page frame: header, view toggle, validation panel,
 * and whichever view is active.
 *
 * Ported from wacrm's `src/components/flows/flow-editor-shell.tsx` and
 * `header.tsx`, merged since our header is materially smaller without
 * their locale switcher and beta-flag banner.
 *
 * The provider mounts here, above the view toggle, which is what lets a
 * user flip between the canvas and the list mid-edit without losing
 * unsaved work.
 */

import { useState } from 'react'
import { DashboardLink, useDashboardNavigation } from '@/components/dashboard-navigation-progress'

import {
  ArrowLeft,
  Check,
  History,
  LayoutList,
  Loader2,
  Network,
  Pause,
  Play,
  Save,
  Trash2,
} from 'lucide-react'

import { FlowEditorProvider, useFlowEditor } from './flow-editor-state'
import { FlowBuilder } from './flow-builder'
import { FlowCanvas } from './flow-canvas'
import { ValidationPanel } from './validation-panel'
import { TRIGGER_META } from '@/lib/flows/node-meta'
import type { FlowNodeRow, FlowRow } from '@/lib/flows/types'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface TagOption {
  id: string
  name: string
}

export function FlowEditorShell({
  flow,
  nodes,
  tags,
  canEdit,
}: {
  flow: FlowRow
  nodes: FlowNodeRow[]
  tags: TagOption[]
  canEdit: boolean
}) {
  return (
    <FlowEditorProvider flow={flow} initialNodes={nodes} canEdit={canEdit}>
      <EditorBody tags={tags} />
    </FlowEditorProvider>
  )
}

function EditorBody({ tags }: { tags: TagOption[] }) {
  const confirm = useConfirm()
  const {
    flow,
    state,
    setState,
    dirty,
    saving,
    activating,
    canActivate,
    canEdit,
    save,
    setActive,
    remove,
  } = useFlowEditor()

  const { navigate } = useDashboardNavigation()
  const [view, setView] = useState<'canvas' | 'list'>('canvas')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const isActive = state.status === 'active'
  const trigger = TRIGGER_META[state.trigger_type]

  const leave = async () => {
    if (dirty) {
      const ok = await confirm({
        title: 'Leave without saving?',
        description: 'You have unsaved changes to this flow.',
        confirmLabel: 'Discard changes',
        destructive: true,
      })
      if (!ok) return
    }
    navigate('/admin/flows')
  }

  return (
    <div className="animate-in space-y-5 pb-20 duration-500 fade-in">
      {/* ---- header ---- */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={leave}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> All flows
        </button>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <input
              className="w-full max-w-xl border-0 bg-transparent p-0 text-2xl font-bold outline-none focus:ring-0 disabled:opacity-100"
              value={state.name}
              onChange={(e) => setState((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Untitled flow"
              disabled={!canEdit}
            />
            <input
              className="mt-1 w-full max-w-xl border-0 bg-transparent p-0 text-sm text-muted-foreground outline-none focus:ring-0 disabled:opacity-100"
              value={state.description}
              onChange={(e) => setState((prev) => ({ ...prev, description: e.target.value }))}
              placeholder="Add a short description…"
              disabled={!canEdit}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className={cn('badge', trigger.pillClass)}>{trigger.label}</span>
              <span
                className={cn(
                  'badge',
                  isActive
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                    : 'border-border bg-muted text-muted-foreground'
                )}
              >
                {isActive ? 'Live' : 'Draft'}
              </span>
              <span className="text-xs text-muted-foreground">
                {flow.execution_count} {flow.execution_count === 1 ? 'run' : 'runs'}
              </span>
              {dirty && <span className="text-xs text-amber-600">Unsaved changes</span>}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <DashboardLink href={`/admin/flows/${flow.id}/runs`} className="btn-secondary h-9 px-3 text-xs">
              <History className="mr-1.5 h-3.5 w-3.5" /> Run history
            </DashboardLink>

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => save()}
                  disabled={saving || !dirty}
                  className="btn-secondary h-9 px-3 text-xs"
                >
                  {saving ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Save
                </button>

                <button
                  type="button"
                  onClick={() => setActive(!isActive)}
                  disabled={activating || (!isActive && !canActivate)}
                  title={
                    !isActive && !canActivate
                      ? 'Fix the issues below before going live'
                      : undefined
                  }
                  className="btn-primary h-9 px-3 text-xs"
                >
                  {activating ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : isActive ? (
                    <Pause className="mr-1.5 h-3.5 w-3.5" />
                  ) : (
                    <Play className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  {isActive ? 'Pause' : 'Go live'}
                </button>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="btn-secondary h-9 w-9 p-0 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Delete flow</TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
        </div>

        {!canEdit && (
          <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            You have view-only access to this workspace, so this flow is read-only.
          </p>
        )}
      </div>

      <ValidationPanel />

      {/* ---- view toggle ---- */}
      <div className="inline-flex rounded-lg border p-0.5">
        {(
          [
            { id: 'canvas', label: 'Canvas', icon: Network },
            { id: 'list', label: 'List', icon: LayoutList },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              view === id ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {view === 'canvas' ? <FlowCanvas tags={tags} /> : <FlowBuilder tags={tags} />}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this flow?</DialogTitle>
            <DialogDescription>
              &ldquo;{state.name}&rdquo; and its entire run history will be removed permanently.
              This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmDelete(false)
                void remove()
              }}
              className="gap-1.5"
            >
              <Check className="size-4" /> Delete flow
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
