-- =====================================================================
-- White-label cleanup migration
-- =====================================================================
-- This product is now a white-label, one-time-fee SaaS deployed per
-- business. This migration:
--
--   1. Adds `brand_name` to `businesses` for white-label branding.
--   2. Drops the unused `subscriptions` table (billing was removed).
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

-- 1. Add brand_name column to businesses
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS brand_name TEXT;

-- Seed brand_name from existing business name if not already set
UPDATE public.businesses
  SET brand_name = name
  WHERE brand_name IS NULL;

-- 2. Drop the subscriptions table (no billing in white-label model)
DROP TABLE IF EXISTS public.subscriptions CASCADE;
