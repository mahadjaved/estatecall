import { z } from 'zod'

const option = z.object({
  id: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(24),
})

export const interactiveMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('buttons'),
    body: z.string().trim().min(1).max(1024),
    options: z.array(option.extend({ title: z.string().trim().min(1).max(20) })).min(1).max(3),
  }),
  z.object({
    type: z.literal('list'),
    body: z.string().trim().min(1).max(1024),
    buttonLabel: z.string().trim().min(1).max(20),
    options: z.array(option).min(1).max(10),
  }),
]).refine(({ options }) => new Set(options.map(({ id }) => id)).size === options.length, 'Option IDs must be unique')

export type InteractiveMessage = z.infer<typeof interactiveMessage>
