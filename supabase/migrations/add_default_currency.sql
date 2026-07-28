-- =====================================================================
-- Default deal/listing currency (Settings → Deals & currency)
-- =====================================================================
-- Adds a single account-wide currency preference, mirroring wacrm's
-- `accounts.default_currency` (migration 021 in the reference repo).
-- EstateCall's tenant root is `businesses`, not `accounts`, so the column
-- lands there.
--
-- Reads/writes go through `PATCH /api/account/currency`
-- (requireRole('admin') + service-role client — same pattern as every
-- other admin-gated settings write in this app), not direct RLS-bound
-- writes, so no RLS policy change is required for this column.
--
-- Idempotent — safe to run multiple times.
--
-- Requires the base schema (`public.businesses`) to already exist — run
-- `supabase/schema.sql` first on a brand-new Supabase project before this
-- file or any other file under `supabase/migrations/`. This mirrors the
-- same guard `reconcile_flows_schema.sql` has for `public.flows`.
-- =====================================================================

DO $$ BEGIN
  IF to_regclass('public.businesses') IS NULL THEN
    RAISE EXCEPTION 'public.businesses does not exist — run supabase/schema.sql first, then re-run this migration.';
  END IF;
END $$;

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS default_currency TEXT NOT NULL DEFAULT 'USD';

DO $$ BEGIN
  ALTER TABLE public.businesses
    ADD CONSTRAINT businesses_default_currency_format
    CHECK (default_currency ~ '^[A-Z]{3}$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
