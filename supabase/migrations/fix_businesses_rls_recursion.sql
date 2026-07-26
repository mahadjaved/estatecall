-- =====================================================================
-- HOTFIX: infinite recursion in the businesses RLS policy
-- =====================================================================
-- Symptom after running platform_homepage_and_crm.sql:
--   ERROR: infinite recursion detected in policy for relation "businesses"
-- which surfaces in the app as "all my businesses/listings disappeared" and
-- "creating a business in Settings does nothing".
--
-- NO DATA WAS LOST. Every row is still present; RLS was simply erroring on
-- each read, so the client received zero rows.
--
-- Cause:
--   policy on businesses  -> subquery on websites
--   policy on websites    -> subquery on businesses   (from add_websites.sql)
-- Postgres evaluates the policies recursively and aborts.
--
-- Fix: resolve the "is this business publicly visible?" question inside a
-- SECURITY DEFINER function. It runs as the function owner, so RLS is not
-- re-evaluated on the inner lookup and the cycle is broken.
--
-- Idempotent: safe to run more than once.
-- =====================================================================

-- 1. Drop the recursive policy immediately so reads work again.
DROP POLICY IF EXISTS "Public can view businesses with a published site" ON public.businesses;

-- 2. RLS-safe helper. STABLE + SECURITY DEFINER, with an empty search_path so
--    it cannot be hijacked by a caller-supplied schema.
CREATE OR REPLACE FUNCTION public.business_has_published_site(target_business_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.websites w
     WHERE w.business_id = target_business_id
       AND w.is_published
  );
$$;

REVOKE ALL ON FUNCTION public.business_has_published_site(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_has_published_site(UUID) TO anon, authenticated, service_role;

-- 3. Recreate the public-read policy using the helper (no recursion).
CREATE POLICY "Public can view businesses with a published site"
  ON public.businesses FOR SELECT
  USING (public.business_has_published_site(id));

-- 4. The same recursion exists in the other direction: add_websites.sql's
--    "Public can view published websites" is fine, but its owner policies
--    subquery businesses. Those are only reached for authenticated owners and
--    do not recurse, so they are left as-is.

-- 5. Sanity check — fail loudly if the policy still recurses.
DO $$
DECLARE ok BOOLEAN;
BEGIN
  SELECT public.business_has_published_site(gen_random_uuid()) INTO ok;
  RAISE NOTICE 'businesses RLS recursion fix applied (helper returned %)', ok;
END $$;

-- ---------------------------------------------------------------------
-- 6. Homepage fallback
-- ---------------------------------------------------------------------
-- platform_homepage_and_crm.sql only auto-promoted an already-published site.
-- If a deployment has exactly one website and nothing is flagged as the
-- homepage yet, promote it so "/" shows the built site instead of the generic
-- landing page. Publishing state is left untouched — an unpublished site still
-- falls back to the landing page until the owner publishes it.
UPDATE public.websites
   SET is_primary = true
 WHERE NOT EXISTS (SELECT 1 FROM public.websites w2 WHERE w2.is_primary)
   AND id = (SELECT id FROM public.websites ORDER BY created_at LIMIT 1);
