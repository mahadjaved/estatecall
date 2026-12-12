'use client'

import { usePathname } from 'next/navigation'
import { DashboardSkeleton } from '@/components/dashboard-skeleton'

export default function Loading() {
  return <DashboardSkeleton pathname={usePathname()} />
}
