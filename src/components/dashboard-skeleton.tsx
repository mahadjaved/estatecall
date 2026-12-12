import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export function LoadingRows({
  label,
  className,
  count = 5,
  avatars = false,
}: {
  label: string
  className?: string
  count?: number
  avatars?: boolean
}) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="divide-y divide-border">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex items-center gap-3 px-4 py-4">
            {avatars && <Skeleton className="size-9 shrink-0 rounded-full" />}
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn('h-3 max-w-56', index % 2 ? 'w-3/5' : 'w-2/3')} />
              <Skeleton className="h-2.5 w-1/3 max-w-36" />
            </div>
            <Skeleton className="h-3 w-12 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function LoadingThread() {
  return (
    <div role="status" className="flex h-full flex-col justify-end gap-4 p-6">
      <span className="sr-only">Loading messages…</span>
      <Skeleton aria-hidden="true" className="h-12 w-2/3 max-w-72" />
      <Skeleton aria-hidden="true" className="h-16 w-1/2 max-w-64 self-end" />
      <Skeleton aria-hidden="true" className="h-12 w-1/2 max-w-60" />
    </div>
  )
}

export function DashboardSkeleton({ pathname }: { pathname: string }) {
  const section = pathname.split('/')[2]
  if (section === 'whatsapp' || section === 'tickets') {
    return (
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg border">
        <LoadingRows label={section === 'whatsapp' ? 'Loading conversations…' : 'Loading tickets…'}
          avatars className="w-full sm:w-80 sm:border-r" />
        <div aria-hidden="true" className="hidden flex-1 p-5 sm:block">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="mx-auto mt-36 h-24 w-40" />
        </div>
      </div>
    )
  }

  const table = ['leads', 'appointments', 'logs', 'notifications'].includes(section)
  const panels = !table && ['calendar', 'website', 'widget', 'agents', 'settings'].includes(section)
  const overview = !section
  const detail = pathname.split('/').length > 3
  const label = section === 'leads' ? 'Loading clients…' : 'Loading page…'

  return (
    <div className={cn('space-y-5', section === 'website' && 'p-4 sm:p-6')}>
      <div aria-hidden="true" className="flex items-center justify-between gap-3">
        <div className="w-1/2 space-y-2">
          <Skeleton className="h-7 w-2/3 max-w-44" />
          <Skeleton className="h-4 w-full max-w-72" />
        </div>
        <Skeleton className="h-9 w-24 sm:w-32" />
      </div>
      {table ? (
        <LoadingRows label={label} avatars className="overflow-hidden rounded-xl border" />
      ) : (
        <div role="status">
          <span className="sr-only">{label}</span>
          <div aria-hidden="true" className="space-y-4">
            {overview && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-24" />)}
              </div>
            )}
            {panels || overview || detail ? (
              <div className="grid gap-4 md:grid-cols-3">
                <Skeleton className="h-64 md:col-span-2 md:h-80" />
                <Skeleton className="h-36 md:h-80" />
              </div>
            ) : (
              [0, 1, 2].map((index) => <Skeleton key={index} className="h-28" />)
            )}
          </div>
        </div>
      )}
    </div>
  )
}
