/**
 * The tool registry (section 5): every tool the engine can run, the
 * per-message filter that decides what the model is offered, and the "which
 * toolboxes have tools" answer `open_toolbox` needs.
 *
 * Phase 2 registers the `general` toolbox only; each later phase adds its
 * toolbox file here. Tests inject their own list to exercise the loop with a
 * stubbed model.
 */

import type { AssistantSession, AssistantTool, Toolbox, ToolContext } from './types'
import { authorize } from './authorize'
import { permittedToolboxes } from './toolboxes'
import { generalTools } from './tools/general'

/** Every tool known to this build, grouped by the toolbox that owns it. */
export const ALL_TOOLS: AssistantTool[] = [...generalTools]

/** Toolbox ids that have at least one tool registered. */
export function toolboxesWithTools(): Toolbox[] {
  const present = new Set<Toolbox>()
  for (const tool of ALL_TOOLS) present.add(tool.toolbox)
  return [...present]
}

/**
 * Toolboxes this user may open: permission *and* at least one registered
 * tool. This is the list `open_toolbox` offers and the prompt lists. Tests
 * pass their own list to exercise the loop with a stubbed catalogue.
 */
export function openableToolboxes(
  session: AssistantSession,
  tools: readonly AssistantTool[] = ALL_TOOLS
): Toolbox[] {
  const permitted = permittedToolboxes(session)
  const present = new Set<Toolbox>()
  for (const tool of tools) present.add(tool.toolbox)
  return [...present].filter((toolbox) => permitted.includes(toolbox))
}

/**
 * The declarations for one round: the toolboxes in play, permission-filtered,
 * with `open_toolbox` dropped when there is nothing left to open.
 */
export function declarationsFor(ctx: ToolContext, tools: readonly AssistantTool[] = ALL_TOOLS): unknown[] {
  const openable = ctx.openableToolboxes
  const out: unknown[] = []
  for (const tool of tools) {
    if (tool.name === 'open_toolbox') {
      const remaining = openable.some(
        (toolbox) => toolbox !== 'general' && !ctx.openToolboxes.includes(toolbox)
      )
      if (!remaining) continue
    }
    if (!ctx.openToolboxes.includes(tool.toolbox)) continue
    if (!authorize(tool, ctx.session)) continue
    out.push(typeof tool.declaration === 'function' ? tool.declaration(ctx) : tool.declaration)
  }
  return out
}

/** Every open-and-permitted tool the model may call this round. */
export function runnableTools(ctx: ToolContext, tools: readonly AssistantTool[] = ALL_TOOLS): AssistantTool[] {
  return tools.filter(
    (tool) =>
      ctx.openToolboxes.includes(tool.toolbox) &&
      authorize(tool, ctx.session) &&
      !(tool.name === 'open_toolbox' &&
        !ctx.openableToolboxes.some(
          (toolbox) => toolbox !== 'general' && !ctx.openToolboxes.includes(toolbox)
        ))
  )
}

export function findTool(name: string, tools: readonly AssistantTool[] = ALL_TOOLS): AssistantTool | undefined {
  return tools.find((tool) => tool.name === name)
}
