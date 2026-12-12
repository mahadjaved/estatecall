import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { uuidPattern } from '@/lib/crm/work-server'
import { emptyDraft, workingDraftSchema } from '@/lib/crm/flow-mode/drafts'
import { createServiceClient } from '@/lib/whatsapp/supabase'

async function draftAccess(id: string) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth
  if (!uuidPattern.test(id)) return { response: NextResponse.json({ error: 'Conversation unavailable.' }, { status: 404 }) }
  const db = createServiceClient()
  if (!db) return { response: NextResponse.json({ error: 'Draft service unavailable.' }, { status: 503 }) }
  const { data, error } = await db.rpc('crm_whatsapp_draft_access', {
    p_business: auth.businessId, p_user: auth.userId, p_contact: id,
  })
  if (error) return { response: NextResponse.json({ error: 'Could not check draft access.' }, { status: 503 }) }
  if (data !== true) return { response: NextResponse.json({ error: 'Conversation unavailable.' }, { status: 404 }) }
  return { auth, db }
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const scope = await draftAccess(id)
  if ('response' in scope) return scope.response
  const { auth, db } = scope
  const attempt = new URL(request.url).searchParams.get('attempt')
  if (attempt) {
    if (!uuidPattern.test(attempt)) return NextResponse.json({ error: 'Invalid send request.' }, { status: 400 })
    const { data, error } = await db.from('whatsapp_send_attempts').select('http_status')
      .eq('business_id', auth.businessId).eq('user_id', auth.userId).eq('contact_id', id).eq('request_id', attempt).maybeSingle()
    if (error) return NextResponse.json({ error: 'Could not verify send status.' }, { status: 503 })
    return NextResponse.json({ claimed: Boolean(data), status: data?.http_status ?? null })
  }
  const { data, error } = await db.from('crm_working_drafts').select('version,payload')
    .eq('business_id', auth.businessId).eq('user_id', auth.userId).eq('contact_id', id).maybeSingle()
  if (error) return NextResponse.json({ error: 'Draft could not be restored.' }, { status: 503 })
  return NextResponse.json({ version: data?.version ?? 0, payload: data?.payload ?? emptyDraft })
}

const draftRequest = z.object({ version: z.number().int().min(0), payload: workingDraftSchema }).strict()
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const scope = await draftAccess(id)
  if ('response' in scope) return scope.response
  const { auth, db } = scope
  const parsed = draftRequest.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid draft.' }, { status: 400 })
  const { version, payload } = parsed.data
  if (payload.replyTo && payload.replyTo.contact_id !== id) {
    return NextResponse.json({ error: 'That reply belongs to another conversation.' }, { status: 400 })
  }
  const prefix = auth.businessId + '/outbound/' + auth.userId + '/'
  if (payload.attachment && !payload.attachment.path.startsWith(prefix)) {
    return NextResponse.json({ error: 'Attachment unavailable.' }, { status: 404 })
  }
  const { data, error } = await db.rpc('crm_save_working_draft', {
    p_business: auth.businessId, p_user: auth.userId, p_contact: id, p_version: version, p_payload: payload,
  })
  if (error?.message === 'stale_draft') {
    return NextResponse.json({ error: 'Another tab saved this draft. Reload the saved draft before editing.' }, { status: 409 })
  }
  if (error) return NextResponse.json({ error: 'Could not confirm draft save. Retry before leaving.' }, { status: error.code === 'P0002' ? 404 : 503 })
  return NextResponse.json({ version: data })
}
