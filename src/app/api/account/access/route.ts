import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'

export const dynamic = 'force-dynamic'

/** Small self-only endpoint used by navigation and page/action gates. */
export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  return NextResponse.json({
    user_id: auth.userId,
    business_id: auth.businessId,
    business_name: auth.businessName,
    is_owner: auth.isOwner,
    permissions: auth.permissions,
  })
}
