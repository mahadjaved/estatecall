import { z } from 'zod'
const contact = z.object({ name: z.string().trim().min(1).max(150), email: z.string().email().max(254).optional(), phone: z.string().regex(/^\+?[1-9]\d{6,14}$/).optional(), notes: z.string().max(3000).default('') }).strict().refine(v => v.email || v.phone, 'Ask for an email address or phone number first.')
export const voiceToolSchema = z.discriminatedUnion('name', [
  z.object({ name: z.literal('save_contact'), arguments: contact }).strict(),
  z.object({ name: z.literal('request_viewing'), arguments: z.object({ confirmed: z.literal(true), scheduled_at: z.string().datetime({ offset: true }), timezone: z.string().min(1).max(100).optional(), notes: z.string().max(3000).default('') }).strict() }).strict(),
])
