import { z } from 'zod'

export const bookingSchema = z.object({
  requestId: z.string().regex(/^[\w:.+-]{8,180}$/),
  command: z.enum(['create', 'edit', 'approve', 'confirm', 'reschedule', 'request_reschedule',
    'approve_reschedule', 'deny_reschedule', 'cancel', 'complete', 'no_show', 'assign']),
  id: z.string().uuid().optional(),
  version: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(240).optional(),
  email: z.string().trim().email().max(320).nullish(),
  phone: z.string().trim().max(80).nullish(),
  notes: z.string().max(5000).nullish(),
  outcome: z.string().max(5000).nullish(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  timezone: z.string().max(100).optional(),
  durationMinutes: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60), z.literal(90), z.literal(120)]).optional(),
  kind: z.enum(['showing', 'buyer_consultation', 'seller_consultation']).optional(),
  assigneeId: z.string().uuid().nullish(),
  contactId: z.string().uuid().optional(),
  clientId: z.string().uuid().optional(),
  listingId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  sessionId: z.string().uuid().optional(),
  rescheduleId: z.string().uuid().optional(),
  tokenHash: z.string().optional(),
  replyTo: z.string().max(240).optional(),
}).superRefine((value, ctx) => {
  if (['create', 'reschedule', 'request_reschedule'].includes(value.command) && !value.scheduledAt) {
    ctx.addIssue({ code: 'custom', path: ['scheduledAt'], message: 'Choose a date and time with a time zone.' })
  }
  if (value.command !== 'create' && (!value.id || !value.version)) {
    ctx.addIssue({ code: 'custom', path: ['version'], message: 'Reload the viewing and try again.' })
  }
})

export type BookingCommand = z.input<typeof bookingSchema>

export function statusCommand(from: string, to: string): BookingCommand['command'] | undefined {
  if (from === to) return 'edit'
  if (from === 'pending' && to === 'scheduled') return 'approve'
  if (from === 'scheduled' && to === 'confirmed') return 'confirm'
  if (['pending', 'scheduled', 'confirmed'].includes(from) && to === 'cancelled') return 'cancel'
  if (['scheduled', 'confirmed'].includes(from) && to === 'completed') return 'complete'
  if (['scheduled', 'confirmed'].includes(from) && to === 'no_show') return 'no_show'
}
