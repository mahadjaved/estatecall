/**
 * Builder payload  ⇄  flat `automation_steps` rows.
 *
 * Root steps arrive in order. A `condition` step carries its children under
 * `branches: { yes: [...], no: [...] }`. We walk the tree, assign UUIDs up
 * front so `parent_step_id` references resolve, and write everything in one
 * INSERT.
 */

import { randomUUID } from 'crypto'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { BuilderStepInput, BuilderStepNode } from './types'

interface InsertRow {
  id: string
  automation_id: string
  parent_step_id: string | null
  branch: 'yes' | 'no' | null
  step_type: string
  step_config: Record<string, unknown>
  position: number
}

const MAX_STEPS = 60

export async function replaceSteps(
  automationId: string,
  input: BuilderStepInput[]
): Promise<string | null> {
  const supabase = createServiceClient()
  if (!supabase) return 'Database not configured'

  const { error } = await supabase.from('automation_steps').delete().eq('automation_id', automationId)
  if (error) return error.message
  return insertSteps(automationId, input)
}

export async function insertSteps(
  automationId: string,
  input: BuilderStepInput[]
): Promise<string | null> {
  if (!input || input.length === 0) return null

  const supabase = createServiceClient()
  if (!supabase) return 'Database not configured'

  const looksFlat = input.some((s) => s.branch !== undefined || s.parent_index !== undefined)
  const tree = looksFlat ? seedsToTree(input) : input

  const rows: InsertRow[] = []

  const walk = (steps: BuilderStepInput[], parentId: string | null, branch: 'yes' | 'no' | null) => {
    steps.forEach((step, index) => {
      if (rows.length >= MAX_STEPS) return
      const id = randomUUID()
      rows.push({
        id,
        automation_id: automationId,
        parent_step_id: parentId,
        branch,
        step_type: step.step_type,
        step_config: step.step_config ?? {},
        position: index,
      })
      if (step.step_type === 'condition' && step.branches) {
        if (step.branches.yes?.length) walk(step.branches.yes, id, 'yes')
        if (step.branches.no?.length) walk(step.branches.no, id, 'no')
      }
    })
  }

  walk(tree, null, null)
  if (rows.length === 0) return null

  const { error } = await supabase.from('automation_steps').insert(rows)
  return error?.message ?? null
}

/** Flat template seeds (with parent_index / branch) → nested tree. */
function seedsToTree(seeds: BuilderStepInput[]): BuilderStepInput[] {
  const nodes: BuilderStepInput[] = seeds.map((s) => ({ ...s, branches: { yes: [], no: [] } }))
  const roots: BuilderStepInput[] = []

  nodes.forEach((node, i) => {
    const seed = seeds[i]
    if (seed.parent_index == null) {
      roots.push(node)
      return
    }
    const parent = nodes[seed.parent_index]
    if (!parent) {
      roots.push(node)
      return
    }
    parent.branches = parent.branches ?? { yes: [], no: [] }
    const bucket = (seed.branch ?? 'yes') as 'yes' | 'no'
    ;(parent.branches[bucket] ??= []).push(node)
  })

  return roots
}

interface DbStep {
  id: string
  parent_step_id: string | null
  branch: 'yes' | 'no' | null
  step_type: string
  step_config: Record<string, unknown> | null
  position: number
}

/** Load the flat rows and rebuild the nested shape the builder expects. */
export async function loadStepsTree(automationId: string): Promise<BuilderStepNode[]> {
  const supabase = createServiceClient()
  if (!supabase) return []

  const { data, error } = await supabase
    .from('automation_steps')
    .select('*')
    .eq('automation_id', automationId)
    .order('position', { ascending: true })

  if (error || !data) return []

  const rows = data as DbStep[]
  const byId = new Map<string, BuilderStepNode>()

  for (const row of rows) {
    byId.set(row.id, {
      id: row.id,
      step_type: row.step_type as BuilderStepNode['step_type'],
      step_config: row.step_config ?? {},
      branches: { yes: [], no: [] },
    })
  }

  const roots: BuilderStepNode[] = []
  for (const row of rows) {
    const node = byId.get(row.id)
    if (!node) continue
    if (row.parent_step_id) {
      const parent = byId.get(row.parent_step_id)
      if (parent) parent.branches[(row.branch ?? 'yes') as 'yes' | 'no'].push(node)
      else roots.push(node)
    } else {
      roots.push(node)
    }
  }

  return roots
}
