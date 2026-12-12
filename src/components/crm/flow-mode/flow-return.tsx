'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { DashboardLink, useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { Button } from '@/components/ui/button'

export function FlowReturn({ beforeReturn }: { beforeReturn?: () => Promise<boolean> } = {}) {
  const flow = useSearchParams().get('flow')
  const { navigate } = useDashboardNavigation()
  const [waiting, setWaiting] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [flow])
  if (!flow || !/^[0-9a-f-]{36}$/i.test(flow)) return null
  const href = '/admin/flow-mode?session=' + encodeURIComponent(flow)
  return <div className="flex flex-wrap items-center gap-2">
    {beforeReturn ? <Button size="sm" variant="outline" disabled={waiting} onClick={async () => {
      setWaiting(true)
      setFailed(false)
      try {
        if (await beforeReturn()) navigate(href)
        else setFailed(true)
      } catch { setFailed(true) }
      finally { setWaiting(false) }
    }}>{waiting ? 'Saving draft…' : 'Return to Flow Mode'}</Button>
      : <Button asChild size="sm" variant="outline"><DashboardLink href={href}>Return to Flow Mode</DashboardLink></Button>}
    {failed && <span role="alert" className="text-xs text-destructive">The draft could not be saved. Keep this thread open and retry.</span>}
  </div>
}
