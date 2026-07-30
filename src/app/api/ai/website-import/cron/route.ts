import { NextRequest, NextResponse } from 'next/server'
import { runDueWebsiteImports } from '@/lib/website-import/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  const authorization = request.headers.get('authorization') || ''
  const userAgent = request.headers.get('user-agent') || ''

  if (secret && authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  if (!secret && process.env.NODE_ENV === 'production' && !/vercel-cron/i.test(userAgent)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limit = Math.min(Math.max(Number(request.nextUrl.searchParams.get('limit') || 3), 1), 10)
  const result = await runDueWebsiteImports(limit)
  return NextResponse.json({ success: true, ...result })
}
