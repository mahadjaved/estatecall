import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function POST() {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { error } = await db.from('whatsapp_inbox_presence').upsert({
    business_id: auth.businessId,
    user_id: auth.userId,
    last_seen_at: new Date().toISOString(),
  }, { onConflict: 'business_id,user_id' })
  if (error) return NextResponse.json({ error: 'Could not update availability' }, { status: 502 })
  return new NextResponse(null, { status: 204 })
}
