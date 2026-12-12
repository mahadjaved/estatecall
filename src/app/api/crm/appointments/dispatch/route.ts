import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { dispatchBookings } from '@/lib/crm/booking/outbox'

export async function POST(request: Request) {
  const secret = process.env.BOOKING_DISPATCH_SECRET
  const supplied = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from('Bearer ' + secret)
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const db = createServiceClient()
  try {
    if (!db) throw new Error('Database unavailable')
    await dispatchBookings(db)
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Booking dispatch temporarily unavailable' }, { status: 503 })
  }
}
