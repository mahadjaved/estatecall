/**
 * GET   /api/ai/config → the business's AI setup (never includes the key)
 * PATCH /api/ai/config → update provider, model, prompt and toggles
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { requireRole, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { ensureAiConfigRow, isAiProvider, toPublicAiConfig, type AiConfigRow } from '@/lib/ai/config'
import { AI_PROVIDER_META } from '@/lib/ai/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const row = await ensureAiConfigRow(auth.businessId)
  if (!row) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  return NextResponse.json({ config: toPublicAiConfig(row), providers: AI_PROVIDER_META })
}

interface PatchBody {
  provider?: string
  model?: string
  api_key?: string | null
  system_prompt?: string | null
  temperature?: number
  is_active?: boolean
  auto_reply_enabled?: boolean
  auto_reply_max_per_conversation?: number
  use_knowledge_base?: boolean
}

export async function PATCH(request: NextRequest) {
  const auth = await requireRole('admin')
  if (isDenied(auth)) return auth.response

  let body: PatchBody
  try {
    body = (await request.json()) as PatchBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const row = await ensureAiConfigRow(auth.businessId)
  if (!row) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const updates: Record<string, unknown> = {}

  if (body.provider !== undefined) {
    if (!isAiProvider(body.provider)) {
      return NextResponse.json({ error: 'Unsupported provider' }, { status: 400 })
    }
    updates.provider = body.provider
    // Switching provider invalidates the stored key and the model.
    if (body.provider !== row.provider) {
      updates.api_key = null
      updates.model = body.model?.trim() || AI_PROVIDER_META[body.provider].defaultModel
    }
  }

  if (body.model !== undefined && updates.model === undefined) {
    const model = body.model.trim()
    if (!model) return NextResponse.json({ error: 'Model is required' }, { status: 400 })
    updates.model = model
  }

  // Empty string clears the key; undefined leaves it unchanged.
  if (body.api_key !== undefined) updates.api_key = body.api_key?.trim() || null

  if (body.system_prompt !== undefined) updates.system_prompt = body.system_prompt?.trim() || null

  if (body.temperature !== undefined) {
    const t = Number(body.temperature)
    if (!Number.isFinite(t) || t < 0 || t > 2) {
      return NextResponse.json({ error: 'Temperature must be between 0 and 2' }, { status: 400 })
    }
    updates.temperature = t
  }

  if (body.auto_reply_max_per_conversation !== undefined) {
    const n = Math.floor(Number(body.auto_reply_max_per_conversation))
    if (!Number.isFinite(n) || n < 1 || n > 50) {
      return NextResponse.json({ error: 'Reply cap must be between 1 and 50' }, { status: 400 })
    }
    updates.auto_reply_max_per_conversation = n
  }

  if (body.is_active !== undefined) updates.is_active = Boolean(body.is_active)
  if (body.auto_reply_enabled !== undefined) updates.auto_reply_enabled = Boolean(body.auto_reply_enabled)
  if (body.use_knowledge_base !== undefined) updates.use_knowledge_base = Boolean(body.use_knowledge_base)

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }
  updates.created_by = auth.userId

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('ai_configs')
    .update(updates)
    .eq('id', row.id)
    .eq('business_id', auth.businessId)
    .select('*')
    .single()

  if (error) {
    console.error('[ai] config update failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ config: toPublicAiConfig(data as AiConfigRow) })
}
