import { randomUUID } from 'node:crypto'
import { bookingError, mutateAppointment } from '@/lib/crm/booking/service'
import { assignClient } from '@/lib/crm/assignments'
import { NextResponse } from 'next/server'
import { requireOwner, isDenied } from '@/lib/business/require-role'
import { normalizePermissions, type PermissionKey } from '@/lib/permissions'
import { createServiceClient } from '@/lib/whatsapp/supabase'

const TARGETS: Record<string, { table: string; permission: PermissionKey }> = {
  listing: { table: 'listings', permission: 'listings' },
  client: { table: 'leads', permission: 'clients' },
  viewing: { table: 'appointments', permission: 'viewings' },
  schedule: { table: 'appointments', permission: 'schedule' },
  ticket: { table: 'tickets', permission: 'tickets' },
}

export async function POST(request: Request) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  const body = (await request.json().catch(() => null)) as { type?: unknown; id?: unknown; assigned_to?: unknown } | null
  if (typeof body?.type !== 'string' || !TARGETS[body.type] || typeof body.id !== 'string') {
    return NextResponse.json({ error: 'A valid type and id are required.' }, { status: 400 })
  }
  const assignedTo = typeof body.assigned_to === 'string' && body.assigned_to ? body.assigned_to : null
  const target = TARGETS[body.type]
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  if (assignedTo) {
    const { data: member } = await supabase
      .from('business_members')
      .select('permissions, role, is_active')
      .eq('business_id', auth.businessId)
      .eq('user_id', assignedTo)
      .maybeSingle()
    const permissions = normalizePermissions((member as any)?.permissions)
    const hasRequiredAccess = permissions[target.permission] === 'full' ||
      ((body.type === 'viewing' || body.type === 'schedule') &&
        (permissions.viewings === 'full' || permissions.schedule === 'full'))
    if (!member || (member as any).role === 'owner' || (member as any).is_active === false || !hasRequiredAccess) {
      return NextResponse.json({ error: `The Sales Agent needs Full Access to ${target.permission}.` }, { status: 400 })
    }
  }

  if (body.type === 'client') {
    const result = await assignClient(supabase, {
      businessId: auth.businessId, clientId: body.id, assigneeId: assignedTo, actorId: auth.userId,
    })
    if (result.error || result.data !== true) {
      return NextResponse.json({ error: 'Could not assign this client.' }, { status: result.error?.code === 'P0002' ? 404 : 400 })
    }
    return NextResponse.json({ ok: true, assigned_to: assignedTo })
  }

  if (body.type === 'viewing' || body.type === 'schedule') {
    const { data } = await supabase.from('appointments').select('booking_version')
      .eq('id', body.id).eq('business_id', auth.businessId).maybeSingle()
    if (!data) return NextResponse.json({ error: 'Viewing unavailable.' }, { status: 404 })
    try {
      const result = await mutateAppointment(supabase, {
        businessId: auth.businessId, actorId: auth.userId, source: body.type === 'schedule' ? 'schedule' : 'viewings',
      }, {
        command: 'assign', requestId: randomUUID(), id: body.id, version: data.booking_version, assigneeId: assignedTo,
      })
      return NextResponse.json({ ok: true, assigned_to: result.appointment.assigned_to })
    } catch (error) {
      return bookingError(error)
    }
  }

  const { data, error } = await supabase
    .from(target.table)
    .update({ assigned_to: assignedTo })
    .eq('id', body.id)
    .eq('business_id', auth.businessId)
    .select('id, assigned_to')
    .single()
  if (error || !data) return NextResponse.json({ error: error?.message || 'Record not found' }, { status: 404 })
  return NextResponse.json({ ok: true, assigned_to: assignedTo })
}
