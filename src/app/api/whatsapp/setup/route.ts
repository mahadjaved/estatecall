import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST() {
  try {
    const supabase = await createClient()
    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
    }

    const results: string[] = []

    const migrations = [
      'ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS customer_phone TEXT',
      'ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS wa_message_id TEXT',
      'ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS webhook_url TEXT',
    ]

    for (const sql of migrations) {
      try {
        const { error } = await supabase.rpc('exec_sql' as never, { sql } as never)
        if (error) throw error
        results.push(`OK: ${sql.split('ADD COLUMN IF NOT EXISTS ')[1] || sql}`)
      } catch {
        results.push(`SKIP: ${sql.split('ADD COLUMN IF NOT EXISTS ')[1] || sql}`)
      }
    }

    const { data: msgCols } = await supabase
      .from('whatsapp_messages' as never)
      .select('*' as never)
      .limit(0)

    const { data: cfgCols } = await supabase
      .from('whatsapp_config' as never)
      .select('*' as never)
      .limit(0)

    return NextResponse.json({
      success: true,
      results,
      note: 'If SKIP results appear, run the migration manually in Supabase SQL Editor',
      sql: migrations.join(';\n') + ';',
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Setup failed'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
