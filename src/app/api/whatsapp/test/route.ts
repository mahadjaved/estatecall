import { NextRequest, NextResponse } from 'next/server'
import { isDenied, requireAnyPermission } from '@/lib/business/require-role'
import { getConfigByBusinessId, hasCredentials, recordConnectionState } from '@/lib/whatsapp/config'
import { fetchPhoneNumber, inspectWaba, normalizePhone, sendTextMessage } from '@/lib/whatsapp/graph'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function POST(request: NextRequest) {
  const auth = await requireAnyPermission(['whatsapp', 'settings'], 'full')
  if (isDenied(auth)) return auth.response
  const body = await request.json().catch(() => null)
  if (!body || (body.to != null && typeof body.to !== 'string')) {
    return NextResponse.json({ error: 'Invalid connection test' }, { status: 400 })
  }
  const to = normalizePhone(body.to || '')
  if (body.to && (to.length < 8 || to.length > 15)) {
    return NextResponse.json({ error: 'Enter a full international test number' }, { status: 400 })
  }
  const config = await getConfigByBusinessId(auth.businessId)
  if (!hasCredentials(config)) {
    return NextResponse.json({ checks: [{ name: 'Credentials', ok: false, detail: 'Add a Phone Number ID and access token.' }] })
  }

  const creds = { phoneNumberId: config.phone_number_id, accessToken: config.access_token }
  const phone = await fetchPhoneNumber(creds)
  const checks = [{
    name: 'Credentials and phone number', ok: phone.ok,
    detail: phone.ok ? phone.data?.display_phone_number || config.phone_number_id : phone.error || 'Meta could not verify this number.',
  }]
  if (phone.ok) {
    const state = phone.data?.code_verification_status
    checks.push({ name: 'Phone verification', ok: state === 'VERIFIED', detail: state || 'Meta did not return the verification state.' })
  }
  if (config.waba_id && phone.ok) {
    const { registered, apps } = await inspectWaba(config.waba_id, config.access_token)
    const found = registered.data?.data.some((entry) => entry.id === config.phone_number_id) ?? false
    checks.push({
      name: 'Business account pairing', ok: found,
      detail: found ? 'This number belongs to the configured business account.'
        : registered.error || 'This number was absent from the business account’s first 100 numbers.',
    })
    const count = apps.data?.data.length ?? 0
    checks.push({
      name: 'Webhook subscriptions', ok: apps.ok && count > 0,
      detail: apps.ok ? `${count} subscribed app(s); check inbound activity below.` : apps.error || 'Could not read subscriptions.',
    })
  } else if (phone.ok) {
    checks.push({ name: 'Business account pairing', ok: false, detail: 'Add a WhatsApp Business Account ID in Settings.' })
  }

  const db = createServiceClient()
  const { data: lastContact } = await db?.from('contacts').select('last_inbound_at')
    .eq('business_id', auth.businessId).not('last_inbound_at', 'is', null)
    .order('last_inbound_at', { ascending: false }).limit(1).maybeSingle() ?? {}
  checks.push({
    name: 'Inbound activity', ok: Boolean(lastContact?.last_inbound_at),
    detail: lastContact?.last_inbound_at
      ? `Last customer message: ${lastContact.last_inbound_at}`
      : 'No inbound message is recorded yet. Send a message to this business number to test delivery.',
  })
  if (to && phone.ok) {
    const result = await sendTextMessage(creds, to, 'EstateCall WhatsApp connection test.')
    checks.push({
      name: 'Test message', ok: result.ok,
      detail: result.ok ? 'Meta accepted the test message.' : result.error || 'Meta rejected the test message.',
    })
  }
  await recordConnectionState(config.id, {
    connection_status: phone.ok ? 'connected' : 'error',
    last_error: phone.ok ? null : phone.error,
    last_verified_at: new Date().toISOString(),
  })
  return NextResponse.json({ checks })
}
