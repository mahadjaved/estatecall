import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isDenied, requirePermission } from '@/lib/business/require-role'
import { clientPatchSchema, saveClientProfile, versionSchema } from '@/lib/crm/clients'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('clients', 'full')
  if (isDenied(auth)) return auth.response
  const { id } = await params
  const parsed = clientPatchSchema.extend({ version: versionSchema }).safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Enter valid client details.' }, { status: 400 })
  }
  const { version, ...profile } = parsed.data
  if (!Object.keys(profile).length) return NextResponse.json({ error: 'No changes supplied' }, { status: 400 })
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Client service unavailable.' }, { status: 503 })
  return saveClientProfile(db, { businessId: auth.businessId, actorId: auth.userId, isOwner: auth.isOwner, leadId: id, version, profile })
}
