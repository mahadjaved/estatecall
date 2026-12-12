'use client'

/**
 * Flow editor page.
 *
 * Ported from wacrm's `src/app/(dashboard)/flows/[id]/page.tsx`. It
 * loads the flow, its graph, and the workspace's tags (needed by the
 * tag and condition node forms), then hands everything to the shell.
 *
 * The load happens here rather than inside the shell so the shell's
 * provider receives a complete `flow` object on first render — the
 * editor's dirty tracking would otherwise treat the post-load hydration
 * as a user edit.
 */

import { useCallback, useEffect, useState } from 'react'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { useParams } from 'next/navigation'
import { AlertCircle } from 'lucide-react'
import { DashboardSkeleton } from '@/components/dashboard-skeleton'

import { FlowEditorShell } from '@/components/flows/flow-editor-shell'
import { createClient } from '@/lib/supabase/client'
import type { FlowNodeRow, FlowRow } from '@/lib/flows/types'

interface TagOption {
  id: string
  name: string
}

export default function FlowEditorPage() {
  const params = useParams<{ id: string }>()
  const flowId = params.id

  const [flow, setFlow] = useState<FlowRow | null>(null)
  const [nodes, setNodes] = useState<FlowNodeRow[]>([])
  const [tags, setTags] = useState<TagOption[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/flows/${flowId}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not load this flow')

      setFlow(json.flow)
      setNodes(json.nodes || [])
      setCanEdit(Boolean(json.can_edit))

      // Tags come straight from Supabase under the caller's own session,
      // so RLS scopes them — no extra API route needed just to list them.
      const supabase = createClient()
      if (supabase) {
        const { data } = await supabase.from('tags').select('id, name').order('name')
        setTags((data as TagOption[]) || [])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this flow')
    } finally {
      setLoading(false)
    }
  }, [flowId])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) return <DashboardSkeleton pathname="/admin/flows/editor" />

  if (error || !flow) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-dashed p-12 text-center">
        <AlertCircle className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
        <p className="text-sm font-medium">{error || 'Flow not found'}</p>
        <DashboardLink href="/admin/flows" className="btn-secondary mt-5 inline-flex">
          Back to flows
        </DashboardLink>
      </div>
    )
  }

  return <FlowEditorShell flow={flow} nodes={nodes} tags={tags} canEdit={canEdit} />
}
