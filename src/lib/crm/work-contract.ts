import { z } from 'zod'

export const stages = {
  buyer: ['inquiry', 'qualification', 'consultation', 'active_search', 'viewing', 'offer', 'under_contract'],
  seller: ['inquiry', 'qualification', 'consultation', 'property_assessment', 'listing_preparation', 'listed', 'offer_review', 'under_contract'],
} as const
export const taskKinds = ['call', 'message', 'meeting', 'arrange_viewing', 'other'] as const
export const channels = ['whatsapp', 'phone', 'email'] as const
export const purposes = ['service', 'marketing'] as const
export const interests = ['unknown', 'low', 'medium', 'high'] as const
export const representations = ['unknown', 'discussing', 'signed', 'declined'] as const

const stage = z.enum([...new Set([...stages.buyer, ...stages.seller])] as [string, ...string[]])
const title = z.string().trim().min(1).max(160)
const reason = z.string().trim().min(1).max(1000)
const timezone = z.string().min(1).max(120).refine((value) => {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false }
}, 'Select a valid timezone')
const dueAt = z.string().datetime({ offset: true })
const version = z.number().int().positive()
const id = z.string().uuid()
const request = { requestId: id, clientId: id }
const amount = z.number().min(0).max(999_999_999_999.99).multipleOf(0.01).nullable()
const shortValues = z.array(z.string().trim().min(1).max(120)).max(20)

export const requirementsSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  budgetMin: amount,
  budgetMax: amount,
  bedrooms: z.number().int().min(0).max(100).nullable(),
  moveDate: z.string().date().nullable(),
  details: z.object({
    areas: shortValues,
    propertyTypes: shortValues,
    mustHaves: shortValues,
    preferences: z.string().trim().max(2000),
    financing: z.enum(['unknown', 'cash', 'mortgage', 'other']),
    preapproval: z.enum(['unknown', 'pending', 'approved', 'not_applicable']),
    timeline: z.string().trim().max(200),
  }).strict(),
}).strict().refine((value) => value.budgetMin === null || value.budgetMax === null || value.budgetMin <= value.budgetMax, {
  message: 'Maximum budget must be at least the minimum.',
  path: ['budgetMax'],
})

export const nextActionSchema = z.object({ title, kind: z.enum(taskKinds), dueAt, timezone }).strict()
const profile = { title, stage, interest: z.enum(interests), representation: z.enum(representations), requirements: requirementsSchema }
export const createOpportunitySchema = z.object({
  ...request, ...profile, intent: z.enum(['buyer', 'seller']), ownerId: id.optional(), nextAction: nextActionSchema,
}).strict().refine((value) => (stages[value.intent] as readonly string[]).includes(value.stage), {
  message: 'Select a stage for this type of opportunity.',
  path: ['stage'],
})

export const editOpportunitySchema = z.discriminatedUnion('command', [
  z.object({ ...request, ...profile, command: z.literal('update'), version }).strict(),
  z.object({ ...request, command: z.literal('reassign'), version, ownerId: id }).strict(),
  z.object({ ...request, command: z.literal('pause'), version, reason, reviewAt: dueAt, timezone }).strict(),
  z.object({ ...request, command: z.literal('pause_without_review'), version, reason }).strict(),
  z.object({ ...request, command: z.literal('close'), version, state: z.enum(['won', 'lost']), reason: reason.optional() }).strict(),
  z.object({ ...request, command: z.literal('reopen'), version, stage: stage.optional(), nextAction: nextActionSchema }).strict(),
]).refine((value) => value.command !== 'close' || value.state !== 'lost' || Boolean(value.reason), 'Enter a reason for closing as lost.')

export const addTaskSchema = z.object({ ...request, opportunityId: id, version, task: nextActionSchema }).strict()
export const editTaskSchema = z.discriminatedUnion('command', [
  z.object({ ...request, version, command: z.literal('task_start') }).strict(),
  z.object({ ...request, version, command: z.literal('task_defer'), dueAt, timezone }).strict(),
  z.object({ ...request, version, command: z.literal('task_cancel'), notes: reason.optional(), nextAction: nextActionSchema.optional() }).strict(),
])
export const completeTaskSchema = z.object({
  ...request, version, outcome: z.enum(['contacted', 'left_voicemail', 'no_answer', 'done']).optional(),
  notes: z.string().trim().max(2000).optional(), stage: stage.optional(), nextAction: nextActionSchema.optional(),
}).strict()
export const consentSchema = z.object({
  ...request, channel: z.enum(channels), purpose: z.enum(purposes),
  status: z.enum(['opted_in', 'opted_out']), evidence: reason,
}).strict()
