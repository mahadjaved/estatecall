import { z } from 'zod'

export const attachmentSchema = z.object({
  kind: z.enum(['image', 'video', 'document', 'audio']),
  url: z.string().max(4096),
  path: z.string().max(240),
  filename: z.string().max(255),
  voice: z.boolean().optional(),
}).strict()
export const replySchema = z.object({
  id: z.string().uuid(),
  contact_id: z.string().uuid(),
  content: z.string().max(2000),
  sender: z.enum(['user', 'bot', 'agent']),
  message_type: z.string().max(40),
}).strict()

export const workingDraftSchema = z.object({
  text: z.string().max(4096),
  attachment: attachmentSchema.nullable(),
  replyTo: replySchema.nullable(),
  pendingId: z.string().uuid().nullable(),
}).strict()
export type WorkingDraft = z.infer<typeof workingDraftSchema>
export type WorkingAttachment = z.infer<typeof attachmentSchema>
export type WorkingReply = z.infer<typeof replySchema>
export const emptyDraft: WorkingDraft = { text: '', attachment: null, replyTo: null, pendingId: null }

export function isDefiniteSendFailure(status: number, deliveryUnknown?: boolean) {
  return deliveryUnknown !== true && (status < 500 || status === 502)
}

export function messageFromDraft(contactId: string, draft: WorkingDraft) {
  const attachment = draft.attachment
  return {
    contactId, content: draft.text.trim(),
    ...(!attachment && draft.replyTo ? { replyToId: draft.replyTo.id } : {}),
    ...(attachment ? { mediaType: attachment.kind, mediaPath: attachment.path, filename: attachment.filename, voice: attachment.voice } : {}),
  }
}
