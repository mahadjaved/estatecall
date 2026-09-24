import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { voiceDb } from '@/lib/voice/config'
import { voiceError } from '@/lib/voice/http'
export async function GET() {
  const auth = await requirePermission('ai_agent', 'full'); if (isDenied(auth)) return auth.response
  try {
    const { data, error } = await voiceDb().from('agents').select('id,name').eq('business_id', auth.businessId).eq('is_active', true).order('name').limit(100)
    if (error) throw error
    return NextResponse.json({ agents: data || [] }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return voiceError(e) }
}
