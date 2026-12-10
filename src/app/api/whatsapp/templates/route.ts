import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { getConfigByBusinessId } from '@/lib/whatsapp/config'
import { fetchApprovedTemplates } from '@/lib/whatsapp/graph'
import { templateSlots } from '@/lib/whatsapp/templates'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response
  const config = await getConfigByBusinessId(auth.businessId)
  if (!config?.waba_id || !config.access_token) {
    return NextResponse.json({ error: 'Add the WhatsApp Business Account ID and token in Settings.' }, { status: 503 })
  }
  const result = await fetchApprovedTemplates(
    config.waba_id, config.access_token, request.nextUrl.searchParams.get('after') ?? undefined,
  )
  if (!result.ok || !result.data) {
    return NextResponse.json({ error: result.error || 'Could not load approved templates' }, { status: 502 })
  }
  const templates = result.data.data.filter((item) => item.status === 'APPROVED' && templateSlots(item) !== null)
  return NextResponse.json({
    templates,
    nextCursor: result.data.paging?.next ? result.data.paging.cursors?.after ?? null : null,
  })
}
