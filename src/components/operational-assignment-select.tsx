'use client'

import { useEffect, useMemo, useState } from 'react'
import { UserRound } from 'lucide-react'
import { useBusinessAccess } from '@/hooks/use-business-access'
import type { PermissionKey } from '@/lib/permissions'
import { addToast } from '@/lib/toast-store'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

/** Radix Select forbids an empty-string option value, so the "Unassigned"
 *  choice maps to this sentinel (and back to `null` on assign). */
const UNASSIGNED = '__unassigned__'

interface AgentOption {
  user_id: string
  full_name: string
  permissions: Record<string, string>
  is_active: boolean
}

let agentCache: AgentOption[] | null = null
let agentPromise: Promise<AgentOption[]> | null = null

async function loadAgents() {
  if (agentCache) return agentCache
  if (agentPromise) return agentPromise
  agentPromise = fetch('/api/sales-agents', { cache: 'no-store' })
    .then(async (response) => response.ok ? ((await response.json()).agents || []) : [])
    .then((agents) => {
      agentCache = agents
      return agents
    })
    .finally(() => { agentPromise = null })
  return agentPromise
}

export function OperationalAssignmentSelect({
  type,
  permission,
  alternatePermission,
  recordId,
  value,
  onAssigned,
  compact = false,
}: {
  type: 'listing' | 'client' | 'viewing' | 'schedule' | 'ticket'
  permission: PermissionKey
  alternatePermission?: PermissionKey
  recordId: string
  value?: string | null
  onAssigned?: (userId: string | null) => void
  compact?: boolean
}) {
  const { isOwner } = useBusinessAccess()
  const [agents, setAgents] = useState<AgentOption[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (isOwner) void loadAgents().then(setAgents)
  }, [isOwner])

  const eligible = useMemo(
    () => agents.filter((agent) => agent.is_active && (
      agent.permissions?.[permission] === 'full' ||
      (alternatePermission ? agent.permissions?.[alternatePermission] === 'full' : false)
    )),
    [agents, permission, alternatePermission]
  )
  if (!isOwner) return null

  async function assign(next: string) {
    setBusy(true)
    const assignedTo = next || null
    try {
      const response = await fetch('/api/operations/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, id: recordId, assigned_to: assignedTo }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not assign record')
      onAssigned?.(assignedTo)
      addToast({ title: assignedTo ? 'Record assigned' : 'Assignment cleared', type: 'success', variant: 'compact' })
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not assign record', type: 'error', variant: 'compact' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
      onClick={(event) => event.stopPropagation()}
    >
      {!compact ? <UserRound className="h-3.5 w-3.5 shrink-0" /> : null}
      <Select
        value={value || UNASSIGNED}
        onValueChange={(next) => void assign(next === UNASSIGNED ? '' : next)}
        disabled={busy}
      >
        <SelectTrigger
          className="h-7 max-w-[180px] gap-1.5 px-2 py-0 text-xs"
          aria-label="Assign Sales Agent"
        >
          <SelectValue placeholder="Unassigned" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
          {eligible.map((agent) => (
            <SelectItem key={agent.user_id} value={agent.user_id}>
              {agent.full_name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
