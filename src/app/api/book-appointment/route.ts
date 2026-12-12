import { sessionKeyPattern } from '@/lib/crm/identity'
import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { Resend } from 'resend'

function getAppointmentEmailHTML(leadName: string, dateTime: string, businessName: string, timezone?: string) {
  const tz = timezone || 'UTC'
  const date = new Date(dateTime)
  const formattedDate = date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: tz })
  const formattedTime = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: tz })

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
            <h1 style="color:#ffffff;font-size:24px;margin:0;font-weight:700;">Appointment Confirmed</h1>
            <p style="color:rgba(255,255,255,0.7);font-size:14px;margin:8px 0 0 0;">${businessName}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:40px;">
            <p style="font-size:16px;color:#333;margin:0 0 8px 0;">Hi ${leadName},</p>
            <p style="font-size:14px;color:#555;margin:0 0 24px 0;">Your property viewing appointment has been booked successfully. Here are the details:</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8faf9;border-radius:12px;padding:24px;margin:0 0 24px 0;">
              <tr>
                <td style="padding:8px 0;">
                  <span style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:0.5px;">Date</span><br/>
                  <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedDate}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 0;">
                  <span style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:0.5px;">Time</span><br/>
                  <span style="font-size:15px;color:#1a1a1a;font-weight:600;">${formattedTime}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 0;">
                  <span style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:0.5px;">Status</span><br/>
                  <span style="display:inline-block;background:#e8f5e9;color:#1a3a2a;font-size:13px;font-weight:600;padding:4px 12px;border-radius:20px;">Scheduled</span>
                </td>
              </tr>
            </table>
            <p style="font-size:13px;color:#888;margin:0;">If you need to reschedule or cancel, please visit your client portal.</p>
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

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const rawName = body.lead_name || body.name || body.fullName || body.client_name
    const rawEmail = body.lead_email || body.email || body.client_email
    const rawPhone = body.lead_phone || body.phone || body.phone_number || body.client_phone
    const rawTime = body.preferred_time || body.scheduled_at || body.time || body.date_time || body.datetime
    const timezone = body.timezone
    const notes = body.notes || body.description || null


    const lead_name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : ''
    let lead_email = typeof rawEmail === 'string' && rawEmail.trim() ? rawEmail.trim() : null
    let lead_phone = typeof rawPhone === 'string' && rawPhone.trim() ? rawPhone.trim() : null
    const preferred_time = typeof rawTime === 'string' ? rawTime.trim() : ''

    if (lead_email && (
      lead_email.toLowerCase() === 'optional@email.com' ||
      lead_email.toLowerCase() === 'n/a' ||
      lead_email.toLowerCase() === 'none' ||
      lead_email.toLowerCase() === 'null' ||
      !lead_email.includes('@')
    )) {
      lead_email = null
    }

    if (lead_phone && (
      lead_phone.toLowerCase() === 'customer_phone_captured' ||
      lead_phone.toLowerCase() === 'n/a' ||
      lead_phone.toLowerCase() === 'none' ||
      lead_phone.toLowerCase() === 'null'
    )) {
      lead_phone = null
    }

    if (!lead_name || !preferred_time) {
      return NextResponse.json({ error: 'lead_name and preferred_time are required' }, { status: 400 })
    }

    const supabase = createServiceClient()
    if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    const context = await resolveDeploymentBusiness(supabase, {
      ids: [body.business_id, body.businessId, body.businessID],
      slugs: [body.business_slug, body.businessSlug, body.slug, body.business_slug_id],
    })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })
    const { business } = context

    const requestedTime = new Date(preferred_time)
    if (isNaN(requestedTime.getTime())) {
      return NextResponse.json({ error: 'Invalid preferred_time format. Please provide a valid ISO date time.' }, { status: 400 })
    }
    // Enforce top-of-hour rule
    if (requestedTime.getMinutes() !== 0 || requestedTime.getSeconds() !== 0) {
      return NextResponse.json({
        error: 'Please choose a time on the hour, e.g. 3:00 PM or 4:00 PM. Times like 3:38 are not allowed.',
      }, { status: 400 })
    }
    const requestedEnd = new Date(requestedTime.getTime() + 45 * 60 * 1000)
    const windowStart = new Date(requestedTime.getTime() - 45 * 60 * 1000)

    const { data: overlapping, error: availabilityError } = await supabase
      .from('appointments')
      .select('id, scheduled_at')
      .eq('business_id', business.id)
      .neq('status', 'cancelled')
      .gte('scheduled_at', windowStart.toISOString())
      .lte('scheduled_at', requestedEnd.toISOString())

    if (availabilityError) return NextResponse.json({ error: 'Could not check availability.' }, { status: 503 })

    if (overlapping && overlapping.length > 0) {
      return NextResponse.json({
        error: 'This time slot conflicts with an existing appointment. Each appointment has a 45-minute window. Please choose a different time.',
      }, { status: 409 })
    }

    const { data: appointment, error } = await supabase
      .from('appointments')
      .insert({
        business_id: business.id,
        ...(typeof body.chat_session_id === 'string' && sessionKeyPattern.test(body.chat_session_id)
          ? { crm_website_session_id: body.chat_session_id } : {}),
        lead_name,
        lead_email,
        lead_phone,
        scheduled_at: preferred_time,
        timezone: timezone || null,
        notes: notes || null,
        status: 'scheduled',
      })
      .select('id, business_id, lead_name, lead_email, lead_phone, scheduled_at, timezone, notes, status, created_at')
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    await supabase.from('notifications').insert({
      business_id: business.id,
      type: 'appointment',
      title: 'New Appointment',
      description: `${lead_name} booked an appointment`,
    })

    if (lead_email && process.env.RESEND_API_KEY) {
      try {
        await new Resend(process.env.RESEND_API_KEY).emails.send({
          from: `${business.name} <onboarding@resend.dev>`,
          to: lead_email,
          subject: `Appointment Confirmed - ${business.name}`,
          html: getAppointmentEmailHTML(lead_name, preferred_time, business.name, timezone || undefined),
        })
      } catch {
        // Email failed but appointment is still created
      }
    }

    return NextResponse.json({ appointment })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
