'use client'

import { useEffect, useState } from 'react'
import { useBusinessAccess } from '@/hooks/use-business-access'

/**
 * Who gets the in-app assistant, and who gets its Settings tab.
 *
 * For now every signed-in member has it. The owner's switches (plan section
 * 10) arrive as an `assistant` flag on /api/account/access and are read here,
 * so the orb and the page clearance in `main-container.tsx` keep following one
 * answer.
 */
export function useAssistantAccess() {
  const { loading, userId, isOwner } = useBusinessAccess()
  const [available, setAvailable] = useState(false)

  // Access is re-read after a permission change, and `loading` flips to true
  // while that happens. Holding the last answer keeps the orb mounted instead
  // of tearing down its canvas and an open panel for a moment.
  useEffect(() => {
    if (!loading) setAvailable(userId !== null)
  }, [loading, userId])

  return { available, isOwner: available && isOwner }
}
