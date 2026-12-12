import { Suspense } from 'react'
import { FlowWorkspace } from '@/components/crm/flow-mode/flow-workspace'

export default function FlowModePage() {
  return <Suspense fallback={<p role="status">Loading Flow Mode…</p>}><FlowWorkspace /></Suspense>
}
