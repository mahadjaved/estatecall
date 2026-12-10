/**
 * The model loop for one message (section 5.1): at most `MAX_ROUNDS` model
 * rounds, tools executed server-side between them, client effects collected,
 * and the open-toolbox list carried through so it grows when the model calls
 * `open_toolbox`.
 *
 * The loop is provider-agnostic — it only needs a `ToolChat`, which is what
 * the tests stub. The system prompt is prepared separately (`planTurn`), so
 * the route can hand it to `createToolChat` at construction.
 */

import type { AiUsage } from '@/lib/ai/types'
import type { FunctionResponseInput, ToolChat } from '@/lib/ai/tool-chat'
import { authorize } from './authorize'
import { buildSystemPrompt, localDateTimeParts } from './prompt'
import { declarationsFor, findTool, openableToolboxes } from './registry'
import { resolveOpenToolboxes } from './toolboxes'
import type {
  AssistantSession,
  AssistantTool,
  ChatReply,
  ClientEffect,
  Toolbox,
  ToolContext,
} from './types'

/** Hard cap of model rounds per message (section 5.1). */
export const MAX_ROUNDS = 6

/** Everything decided once per message, before the model is called. */
export interface TurnPlan {
  system: string
  openToolboxes: Toolbox[]
  openable: Toolbox[]
  now: Date
}

/**
 * Resolve the open-toolbox list (re-filtered against permissions), the
 * openable list and the system prompt for this message.
 */
export function planTurn(
  session: AssistantSession,
  requestedToolboxes: readonly string[],
  now: Date = new Date()
): TurnPlan {
  const openToolboxes = resolveOpenToolboxes(requestedToolboxes, session)
  const openable = openableToolboxes(session)
  const { localDate, localTime } = localDateTimeParts(now, session.timezone)
  return {
    system: buildSystemPrompt({ session, localDate, localTime, openable, open: openToolboxes }),
    openToolboxes,
    openable,
    now,
  }
}

export interface RunArgs {
  chat: ToolChat
  session: AssistantSession
  /** From `planTurn` — the same plan the chat was created with. */
  plan: TurnPlan
  /** The new user turn for this message. */
  userText: string
  /** Bounds every round against the route's deadline. */
  signal?: AbortSignal
  /** Injectable for tests; defaults to the real registry. */
  tools?: readonly AssistantTool[]
  maxRounds?: number
}

export interface RunOutcome extends ChatReply {
  /** Token usage summed over every round, for `ai_usage_log`. */
  usage: AiUsage | null
}

function zeroUsage(): AiUsage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
}

function addUsage(total: AiUsage, round: AiUsage | null): void {
  if (!round) return
  total.promptTokens += round.promptTokens
  total.completionTokens += round.completionTokens
  total.totalTokens += round.totalTokens
}

function hasUsage(usage: AiUsage): boolean {
  return usage.totalTokens > 0 || usage.promptTokens > 0 || usage.completionTokens > 0
}

export async function runAssistantTurn(args: RunArgs): Promise<RunOutcome> {
  const tools = args.tools
  const effects: ClientEffect[] = []
  const ctx: ToolContext = {
    session: args.session,
    openToolboxes: [...args.plan.openToolboxes],
    // An injected catalogue changes which toolboxes have tools at all.
    openableToolboxes: tools
      ? openableToolboxes(args.session, tools)
      : args.plan.openable,
    effects,
    now: args.plan.now,
  }

  const usage = zeroUsage()
  let input: string | FunctionResponseInput[] = args.userText
  let lastText = ''

  for (let round = 0; round < (args.maxRounds ?? MAX_ROUNDS); round++) {
    const declarations = declarationsFor(ctx, tools)
    const reply = await args.chat.sendMessage(input, declarations, args.signal)
    addUsage(usage, reply.usage)
    if (reply.text) lastText = reply.text

    if (!reply.functionCalls?.length) {
      return {
        reply: reply.text || lastText,
        effects,
        actions: [],
        toolboxes: [...ctx.openToolboxes],
        usage: hasUsage(usage) ? usage : null,
      }
    }

    const responses: FunctionResponseInput[] = []
    for (const call of reply.functionCalls) {
      const tool = findTool(call.name, tools)
      let result
      if (!tool || !ctx.openToolboxes.includes(tool.toolbox)) {
        result = { ok: false, message: `Unknown tool: ${call.name}.` }
      } else if (!authorize(tool, args.session)) {
        result = { ok: false, message: `You do not have access to ${call.name}.` }
      } else {
        const parsed = tool.schema.safeParse(call.args)
        if (!parsed.success) {
          const issues = parsed.error.issues
            .slice(0, 3)
            .map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`)
            .join('; ')
          result = { ok: false, message: `Invalid arguments for ${call.name} — ${issues}.` }
        } else {
          try {
            result = await tool.run(ctx, parsed.data)
          } catch (error) {
            result = {
              ok: false,
              message: `${call.name} failed: ${error instanceof Error ? error.message : 'unknown error'}`,
            }
          }
        }
      }
      responses.push({ functionResponse: { name: call.name, response: result } })
    }
    input = responses
  }

  // Round limit reached with tools still pending: say so rather than
  // pretending the last tool result was an answer.
  return {
    reply: lastText || 'I ran out of steps before finishing that. Try asking again in smaller pieces.',
    effects,
    actions: [],
    toolboxes: [...ctx.openToolboxes],
    usage: hasUsage(usage) ? usage : null,
  }
}
