-- Run AFTER add_whatsapp_appointment_drafts.sql, including on existing installs.
-- Transactional: either all prerequisites for atomic upsert are repaired or none.
BEGIN;

-- Prevent concurrent draft writes during deduplication and constraint creation.
LOCK TABLE public.whatsapp_appointment_drafts IN ACCESS EXCLUSIVE MODE;

-- Retain the newest pending draft for each contact (UUID breaks timestamp ties).
-- This does not delete appointments or contacts.
DELETE FROM public.whatsapp_appointment_drafts older
USING public.whatsapp_appointment_drafts newer
WHERE older.business_id = newer.business_id
  AND older.contact_id = newer.contact_id
  AND (older.created_at, older.id) < (newer.created_at, newer.id);

DO $$
BEGIN
  -- A dedicated constraint avoids relying on an old index's name alone.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.whatsapp_appointment_drafts'::regclass
      AND conname = 'whatsapp_drafts_business_contact_key'
      AND contype = 'u'
  ) THEN
    ALTER TABLE public.whatsapp_appointment_drafts
      ADD CONSTRAINT whatsapp_drafts_business_contact_key
      UNIQUE (business_id, contact_id);
  END IF;
END $$;

-- RLS bypass does not grant table privileges. The webhook uses service_role.
-- Do not grant additional access to anonymous or authenticated clients.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_appointment_drafts TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
