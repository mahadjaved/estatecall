import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const businessId = searchParams.get('business_id')

    if (!businessId) {
      return NextResponse.json({ error: 'business_id is required' }, { status: 400 })
    }

    const supabase = await createClient()
    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const { data: contacts, error: contactsError } = await supabase
      .from('contacts')
      .select('id, business_id, phone_number, name, bot_status, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false })
      .limit(100)

    if (contactsError) {
      console.error('Failed to fetch contacts:', contactsError)
      return NextResponse.json({ error: 'Failed to fetch contacts' }, { status: 500 })
    }

    if (!contacts || contacts.length === 0) {
      return NextResponse.json({ contacts: [] })
    }

    const contactIds = contacts.map((c: { id: string }) => c.id)

    const { data: lastMessages, error: messagesError } = await supabase
      .from('messages')
      .select('contact_id, content, sender, status, timestamp')
      .in('contact_id', contactIds)
      .order('timestamp', { ascending: false })

    if (messagesError) {
      console.error('Failed to fetch last messages:', messagesError)
    }

    const lastMessageMap = new Map<string, { content: string; sender: string; status: string; timestamp: string }>()
    if (lastMessages) {
      for (const msg of lastMessages as Array<{ contact_id: string; content: string; sender: string; status: string; timestamp: string }>) {
        if (!lastMessageMap.has(msg.contact_id)) {
          lastMessageMap.set(msg.contact_id, {
            content: msg.content,
            sender: msg.sender,
            status: msg.status,
            timestamp: msg.timestamp,
          })
        }
      }
    }

    const contactsWithLastMessage = (contacts as Array<{
      id: string
      business_id: string
      phone_number: string
      name: string | null
      bot_status: string
      created_at: string
    }>).map((contact) => {
      const lastMsg = lastMessageMap.get(contact.id)
      return {
        ...contact,
        last_message: lastMsg || null,
      }
    })

    contactsWithLastMessage.sort((a, b) => {
      const aTime = a.last_message?.timestamp || a.created_at
      const bTime = b.last_message?.timestamp || b.created_at
      return new Date(bTime).getTime() - new Date(aTime).getTime()
    })

    return NextResponse.json({ contacts: contactsWithLastMessage })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
