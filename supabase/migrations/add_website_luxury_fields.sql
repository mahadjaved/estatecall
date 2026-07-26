-- =============================================
-- MIGRATION: Website "Atelier" design system fields
-- =============================================
-- Adds the content fields required by the redesigned luxury website system:
--   * hero_image_url  - full-bleed hero photograph
--   * stats           - [{ value, label }] quiet stats strip
--   * social          - { instagram, facebook, linkedin, youtube }
--
-- Also upgrades the template vocabulary:
--   clarity / serenity -> atelier (warm-white gallery aesthetic)
--   pulse              -> noir   (editorial dark aesthetic)
-- and refreshes default brand colors for NEW websites to the quiet-luxury
-- palette. Existing sites keep their custom colors; only rows still using
-- the old stock defaults are migrated to the new champagne-bronze accent.

ALTER TABLE public.websites ADD COLUMN IF NOT EXISTS hero_image_url TEXT;
ALTER TABLE public.websites ADD COLUMN IF NOT EXISTS stats JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.websites ADD COLUMN IF NOT EXISTS social JSONB DEFAULT '{}'::jsonb;

-- New websites get the refined defaults out of the box.
ALTER TABLE public.websites ALTER COLUMN template SET DEFAULT 'atelier';
ALTER TABLE public.websites ALTER COLUMN primary_color SET DEFAULT '#9A7B4F';
ALTER TABLE public.websites ALTER COLUMN secondary_color SET DEFAULT '#6E5638';
ALTER TABLE public.websites ALTER COLUMN font SET DEFAULT 'Inter';

-- Upgrade existing sites to the new template variants.
UPDATE public.websites SET template = 'atelier' WHERE template IN ('clarity', 'serenity');
UPDATE public.websites SET template = 'noir'    WHERE template = 'pulse';

-- Migrate stock-default branding to the quiet-luxury palette (custom colors
-- chosen by owners are left untouched).
UPDATE public.websites SET primary_color   = '#9A7B4F' WHERE primary_color   = '#1a3a2a';
UPDATE public.websites SET secondary_color = '#6E5638' WHERE secondary_color = '#16a34a';
