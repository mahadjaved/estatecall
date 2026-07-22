import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET() {
  try {
    const supabase = await createClient()
    if (!supabase) {
      return NextResponse.json({ error: 'No Supabase client' }, { status: 503 })
    }

    const checks: Record<string, unknown> = {}

    const { data: businesses, error: bizErr } = await supabase
      .from('businesses')
      .select('id, name')
      .limit(5)
    checks.businesses = { count: businesses?.length || 0, error: bizErr?.message || null, data: businesses }

    const { data: waConfig, error: cfgErr } = await supabase
      .from('whatsapp_config')
      .select('*')
      .limit(5)
    checks.whatsapp_config = { count: waConfig?.length || 0, error: cfgErr?.message || null, data: waConfig, columns: waConfig?.[0] ? Object.keys(waConfig[0]) : [] }

    const { data: waConvs, error: convErr } = await supabase
      .from('whatsapp_conversations')
      .select('*')
      .limit(1)
    checks.whatsapp_conversations = { count: waConvs?.length || 0, error: convErr?.message || null, columns: waConvs?.[0] ? Object.keys(waConvs[0]) : [] }

    const { data: waMsgs, error: msgErr } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .limit(1)
    checks.whatsapp_messages = { count: waMsgs?.length || 0, error: msgErr?.message || null, columns: waMsgs?.[0] ? Object.keys(waMsgs[0]) : [] }

    const { data: leads, error: leadsErr } = await supabase
      .from('leads')
      .select('*')
      .limit(1)
    checks.leads = { count: leads?.length || 0, error: leadsErr?.message || null, columns: leads?.[0] ? Object.keys(leads[0]) : [] }

    return NextResponse.json(checks, { status: 200 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unknown' }, { status: 500 })
  }
}
