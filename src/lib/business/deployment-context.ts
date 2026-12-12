import type { SupabaseClient } from '@supabase/supabase-js'

type DeploymentBusiness = {
  id: string
  slug: string
  name: string
}

type DeploymentContext =
  | { business: DeploymentBusiness }
  | { business: null; status: 404 | 503; error: string }

const unavailable = {
  business: null, status: 503, error: 'Agency deployment is not configured.',
} as const

/**
 * Resolve the server's agency first. Public identifiers only confirm that
 * agency; they cannot select a different business from the database.
 */
export async function resolveDeploymentBusiness(
  db: SupabaseClient | null,
  identifiers: { ids?: unknown[]; slugs?: unknown[] } = {},
): Promise<DeploymentContext> {
  if (!db) return unavailable

  const configured = process.env.ESTATECALL_BUSINESS_ID?.trim()
  let query = db.from('businesses').select('id, slug, name')
  if (configured) query = query.eq('id', configured)

  const { data, error } = await query.limit(2)
  if (error || data?.length !== 1) return unavailable

  const [business] = data
  const matches = (values: unknown[] | undefined, expected: string) =>
    !values?.some((value) => value != null && (typeof value !== 'string' || value.trim() !== expected))

  if (!matches(identifiers.ids, business.id) || !matches(identifiers.slugs, business.slug)) {
    return { business: null, status: 404, error: 'Business not found.' }
  }

  return { business }
}
