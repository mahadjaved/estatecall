'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Message } from './types'

export default function MediaGallery({ messages, selectedId, onSelect }: {
  messages: Message[]
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const items = messages.filter((message) => message.media_url && ['image', 'video', 'sticker'].includes(message.message_type))
  const index = items.findIndex((item) => item.id === selectedId)
  const current = items[index]
  const move = (delta: number) => {
    const next = items[index + delta]
    if (next) onSelect(next.id)
  }
  return (
    <Dialog open={Boolean(current)} onOpenChange={(open) => { if (!open) onSelect(null) }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" onKeyDown={(event) => {
        if (event.target instanceof HTMLVideoElement) return
        if (event.key === 'ArrowLeft') move(-1)
        if (event.key === 'ArrowRight') move(1)
      }}>
        <DialogHeader><DialogTitle>Attachment {index + 1} of {items.length}</DialogTitle></DialogHeader>
        {current?.message_type === 'video'
          ? <video key={current.id} src={current.media_url ?? ''} controls className="max-h-[65vh] w-full" />
          : current && <img src={current.media_url ?? ''} alt={current.content || 'Chat attachment'}
            className="mx-auto max-h-[65vh] max-w-full object-contain" />}
        {current?.content && <p className="whitespace-pre-wrap text-sm">{current.content}</p>}
        {current && <div className="flex justify-between gap-3 text-sm">
          <button type="button" disabled={index <= 0} onClick={() => move(-1)} className="underline disabled:opacity-50">Previous</button>
          <a href={current.media_url?.startsWith('/api/whatsapp/media/')
            ? `${current.media_url}?download=1` : current.media_url ?? '#'} download className="underline">Download</a>
          <button type="button" disabled={index + 1 >= items.length} onClick={() => move(1)} className="underline disabled:opacity-50">Next</button>
        </div>}
      </DialogContent>
    </Dialog>
  )
}
