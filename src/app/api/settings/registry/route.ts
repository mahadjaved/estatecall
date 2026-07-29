/**
 * GET /api/settings/registry
 *
 * Server-side discovery endpoint for the Settings page: walks `src/` for
 * every `*.setting.tsx` file (see `discoverSettingModules()`) and returns
 * the list of module specifiers. This has to be a Route Handler rather
 * than something read directly in a Server Component page, because this
 * app's dashboard pages are all Client Components (no Server Component
 * page exists under `(dashboard)` today) — bundling `node:fs` into a
 * client chunk fails, so the filesystem walk is isolated here, in a
 * handler that always runs server-side, and the client page fetches the
 * resulting list over HTTP.
 */

import { NextResponse } from 'next/server'
import { discoverSettingModules } from '@/lib/settings-registry/discover'
import { requirePermission, isDenied } from '@/lib/business/require-role'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePermission('settings', 'view')
  if (isDenied(auth)) return auth.response
  const specifiers = discoverSettingModules()
  return NextResponse.json({ specifiers })
}
