/**
 * GET /api/flows/templates — the starter-template gallery.
 *
 * Summary shape only (slug, name, description, trigger, node count).
 * The full graph is applied server-side by `POST /api/flows` with a
 * `template_slug`, so the browser never needs to hold or re-post it.
 */

import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { FLOW_TEMPLATES } from '@/lib/flows/templates'

export const runtime = 'nodejs'

export async function GET() {
  const auth = await requirePermission('flows', 'view')
  if (isDenied(auth)) return auth.response

  return NextResponse.json({
    templates: FLOW_TEMPLATES.map((t) => ({
      slug: t.slug,
      name: t.name,
      description: t.description,
      trigger_type: t.trigger_type,
      node_count: t.nodes.length,
    })),
  })
}
