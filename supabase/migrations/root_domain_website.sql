-- The builder has one public website. It is always the root-domain website.
-- These legacy fields remain for backwards compatibility, but are no longer
-- exposed as dashboard choices.
ALTER TABLE public.websites ALTER COLUMN is_published SET DEFAULT true;
ALTER TABLE public.websites ALTER COLUMN is_primary SET DEFAULT true;

-- Existing builder sites must remain visible after the route migration.
UPDATE public.websites SET is_published = true;

-- Safely establish a primary site for installations created before the
-- root-domain model. The unique partial index permits exactly one primary row.
UPDATE public.websites
SET is_primary = true
WHERE NOT EXISTS (SELECT 1 FROM public.websites w WHERE w.is_primary)
  AND id = (SELECT id FROM public.websites ORDER BY created_at ASC LIMIT 1);
