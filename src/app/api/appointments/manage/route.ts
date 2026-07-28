import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { Resend } from 'resend'

function getCancellationEmailHTML(leadName: string, dateTime: string, businessName: string) {
  const date = new Date(dateTime)
  const formattedDate = date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  const formattedTime = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
        <tr>
          <td style="background:#1a3a2a;padding:32px 40px;text-align:center;">
            <h1 style="color:#ffffff;font-size:24px;margin:0;font-weight:700;">Appointment Cancelled</h1>
            <p style="color:rgba(255,255,255,0.7);font-size:14px;margin:8px 0 0 0;">${businessName}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;">
            <p style="font-size:16px;color:#333;margin:0 0 8px 0;">Hi ${leadName},</p>
            <p style="font-size:14px;color:#555;margin:0 0 24px 0;">Your appointment has been cancelled successfully.</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#fef2f2;border-radius:12px;padding:24px;margin:0 0 24px 0;">
              <tr><td style="padding:8px 0;"><span style="font-size:12px;color:#888;">Date:</span> <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedDate}</span></td></tr>
              <tr><td style="padding:8px 0;"><span style="font-size:12px;color:#888;">Time:</span> <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedTime}</span></td></tr>
              <tr><td style="padding:8px 0;"><span style="display:inline-block;background:#fee2e2;color:#991b1b;font-size:13px;font-weight:600;padding:4px 12px;border-radius:20px;">Cancelled</span></td></tr>
            </table>
            <p style="font-size:13px;color:#888;margin:0;">You can book a new appointment anytime through our portal.</p>
          </td>
        </tr>
        <tr>
          <td style="background:#f8faf9;padding:20px 40px;text-align:center;border-top:1px solid #eee;">
            <p style="font-size:12px;color:#aaa;margin:0;">Powered by your real estate team</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

function getRescheduleEmailHTML(leadName: string, newDateTime: string, businessName: string) {
  const date = new Date(newDateTime)
  const formattedDate = date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  const formattedTime = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
        <tr>
          <td style="background:#1a3a2a;padding:32px 40px;text-align:center;">
            <h1 style="color:#ffffff;font-size:24px;margin:0;font-weight:700;">Appointment Rescheduled</h1>
            <p style="color:rgba(255,255,255,0.7);font-size:14px;margin:8px 0 0 0;">${businessName}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;">
            <p style="font-size:16px;color:#333;margin:0 0 8px 0;">Hi ${leadName},</p>
            <p style="font-size:14px;color:#555;margin:0 0 24px 0;">Your appointment has been rescheduled. Here are the updated details:</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8faf9;border-radius:12px;padding:24px;margin:0 0 24px 0;">
              <tr><td style="padding:8px 0;"><span style="font-size:12px;color:#888;">New Date:</span> <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedDate}</span></td></tr>
              <tr><td style="padding:8px 0;"><span style="font-size:12px;color:#888;">New Time:</span> <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedTime}</span></td></tr>
              <tr><td style="padding:8px 0;"><span style="display:inline-block;background:#e8f5e9;color:#1a3a2a;font-size:13px;font-weight:600;padding:4px 12px;border-radius:20px;">Rescheduled</span></td></tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="background:#f8faf9;padding:20px 40px;text-align:center;border-top:1px solid #eee;">
            <p style="font-size:12px;color:#aaa;margin:0;">Powered by your real estate team</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 })
    }

    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: appointment, error: fetchError } = await supabase
      .from('appointments')
      .select('*, businesses(name)')
      .eq('id', id)
      .single()

    if (fetchError || !appointment) {
      return NextResponse.json({ error: 'Appointment not found' }, { status: 404 })
    }

    const { error } = await supabase
      .from('appointments')
      .update({ status: 'cancelled' })
      .eq('id', id)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const businessName = (appointment.businesses as { name: string } | null)?.name || 'Your Team'

    if (appointment.lead_email && process.env.RESEND_API_KEY) {
      try {
        await new Resend(process.env.RESEND_API_KEY).emails.send({
          from: `${businessName} <onboarding@resend.dev>`,
          to: appointment.lead_email,
          subject: `Appointment Cancelled - ${businessName}`,
          html: getCancellationEmailHTML(appointment.lead_name, appointment.scheduled_at, businessName),
        })
      } catch { /* */ }
    }

    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  try {
    const { id, scheduled_at } = await request.json()

    if (!id || !scheduled_at) {
      return NextResponse.json({ error: 'id and scheduled_at are required' }, { status: 400 })
    }

    const supabase = await createClient()

    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: appointment, error: fetchError } = await supabase
      .from('appointments')
      .select('*, businesses(name)')
      .eq('id', id)
      .single()

    if (fetchError || !appointment) {
      return NextResponse.json({ error: 'Appointment not found' }, { status: 404 })
    }

    const { error } = await supabase
      .update({ scheduled_at, status: 'scheduled' })
      .eq('id', id)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const businessName = (appointment.businesses as { name: string } | null)?.name || 'Your Team'

    if (appointment.lead_email && process.env.RESEND_API_KEY) {
      try {
        await new Resend(process.env.RESEND_API_KEY).emails.send({
          from: `${businessName} <onboarding@resend.dev>`,
          to: appointment.lead_email,
          subject: `Appointment Rescheduled - ${businessName}`,
          html: getRescheduleEmailHTML(appointment.lead_name, scheduled_at, businessName),
        })
      } catch { /* */ }
    }

    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
