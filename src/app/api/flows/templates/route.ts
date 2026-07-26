import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { listFlowTemplates } from '@/lib/flows/templates'

export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  return NextResponse.json({
    templates: listFlowTemplates().map((template) => ({
      slug: template.slug,
      name: template.name,
      description: template.description,
      icon: template.icon,
      trigger_type: template.trigger_type,
      node_count: template.nodes.length,
    })),
  })
}
