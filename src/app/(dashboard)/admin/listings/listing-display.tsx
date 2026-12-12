'use client'

import { useState } from 'react'
import { ImageOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn, formatPrice } from '@/lib/utils'
import { LISTING_STATUSES, type Listing } from '@/types'

export function listingAddress(listing: Listing) {
  return [listing.street_address, listing.city, [listing.state, listing.zip].filter(Boolean).join(' ')]
    .filter(Boolean).join(', ')
}

export function ListingPrice({ listing, currency }: { listing: Listing; currency: string }) {
  return (
    <span className="break-words font-medium tabular-nums">
      {listing.price == null ? 'Price on request' : formatPrice(listing.price, currency)}
      {listing.price != null && listing.listing_type === 'for_rent' && (
        <span className="whitespace-nowrap text-xs font-normal text-muted-foreground"> / mo</span>
      )}
    </span>
  )
}

export function ListingStatusBadge({ listing }: { listing: Listing }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant="secondary" className="rounded-md font-normal">
        {LISTING_STATUSES.find(({ value }) => value === listing.status)?.label ?? listing.status}
      </Badge>
      {!listing.is_active && listing.status !== 'inactive' && (
        <span className="text-xs text-muted-foreground">Deactivated</span>
      )}
    </span>
  )
}

export function ListingImage({
  src, alt = '', className, loading, contain = false,
}: {
  src?: string
  alt?: string
  className?: string
  loading?: 'eager' | 'lazy'
  contain?: boolean
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  return (
    <div className={cn('relative grid shrink-0 place-items-center overflow-hidden bg-muted text-muted-foreground', className)}>
      {src && src !== failedSrc ? (
        // eslint-disable-next-line @next/next/no-img-element -- Listing photos can come from an agency's storage host.
        <img
          src={src}
          alt={alt}
          loading={loading}
          decoding="async"
          className={cn('absolute inset-0 size-full', contain ? 'object-contain' : 'object-cover')}
          onError={() => setFailedSrc(src)}
        />
      ) : <ImageOff className="size-5" role={alt ? 'img' : undefined} aria-label={alt ? 'Photo unavailable' : undefined} aria-hidden={!alt} />}
    </div>
  )
}
