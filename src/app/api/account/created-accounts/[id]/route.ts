/**
 * DELETE /api/account/created-accounts/[id] — owner-only delete user account by path param.
 */

import { NextResponse } from 'next/server'
import { deleteAccountById } from '../route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  if (!id) return NextResponse.json({ error: 'Account ID is required' }, { status: 400 })
  return deleteAccountById(id)
}
