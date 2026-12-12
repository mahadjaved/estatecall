'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ListingImage } from './listing-display'

interface Props {
  photos: string[]
  initialIndex: number
  returnFocus: HTMLButtonElement | null
  onClose: () => void
}

export default function ListingPhotoDialog({ photos, initialIndex, returnFocus, onClose }: Props) {
  const [activeIndex, setActiveIndex] = useState(initialIndex)
  const photoCount = photos.length

  function movePhoto(offset: number) {
    setActiveIndex((index) => (index + photoCount + offset) % photoCount)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent
        aria-describedby={undefined}
        className="w-[calc(100%-2rem)] max-w-5xl rounded-lg p-3 sm:p-5"
        onCloseAutoFocus={(event) => {
          if (returnFocus?.isConnected) {
            event.preventDefault()
            returnFocus.focus()
          }
        }}
        onKeyDown={(event) => {
          if (photoCount < 2 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
          event.preventDefault()
          movePhoto(event.key === 'ArrowLeft' ? -1 : 1)
        }}
      >
        <DialogTitle className="pr-8 text-base">Listing photos</DialogTitle>
        <ListingImage src={photos[activeIndex]} alt={`Listing photo ${activeIndex + 1}`} className="aspect-video max-h-[65dvh] w-full rounded-md" contain />
        {photoCount > 1 && (
          <div className="flex items-center justify-between gap-3">
            <Button variant="outline" size="icon" aria-label="Previous photo" onClick={() => movePhoto(-1)}><ChevronLeft /></Button>
            <span role="status" className="text-sm tabular-nums text-muted-foreground">{activeIndex + 1} of {photoCount}</span>
            <Button variant="outline" size="icon" aria-label="Next photo" onClick={() => movePhoto(1)}><ChevronRight /></Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
