-- =====================================================================
-- Allow the Website Knowledge Import tidy pass to log its usage
-- =====================================================================
-- The import pipeline now runs an invisible AI pass that reorganizes raw
-- scraped page text into a clean knowledge brief (using the business's own
-- configured provider key). Its calls are logged to ai_usage_log with
-- mode = 'website_import', but the table's CHECK constraint only permits
-- ('auto_reply', 'draft', 'playground', 'test'). Logging would silently fail
-- (logAiUsage swallows errors, so imports themselves were never at risk).
--
-- This migration replaces the mode CHECK with the extended set.
-- Idempotent — safe to run more than once.
-- =====================================================================

DO $$
DECLARE
  c RECORD;
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'ai_usage_log'
  ) THEN
    -- Drop whatever CHECK constraints currently reference the mode column,
    -- regardless of how they were named across deployments. Word-boundary
    -- regex so a constraint on `model` can never match.
    FOR c IN
      SELECT con.oid, con.conname
        FROM pg_constraint con
       WHERE con.conrelid = 'public.ai_usage_log'::regclass
         AND con.contype = 'c'
         AND pg_get_constraintdef(con.oid) ~* '\mmode\M'
    LOOP
      EXECUTE format('ALTER TABLE public.ai_usage_log DROP CONSTRAINT %I', c.conname);
    END LOOP;

    ALTER TABLE public.ai_usage_log
      ADD CONSTRAINT ai_usage_log_mode_check
      CHECK (mode IN ('auto_reply', 'draft', 'playground', 'test', 'website_import'));
  END IF;
END $$;
