-- =====================================================================
-- Make WhatsApp appointment confirmation a one-draft-per-contact flow.
--
-- Older code deleted then inserted drafts without a uniqueness constraint.
-- Concurrent messages could leave multiple pending rows, allowing repeated
-- YES taps to process an older draft after the newest one was removed.
-- Idempotent and safe on existing deployments.
-- =====================================================================

-- Keep the newest pending draft for each business/contact pair.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY business_id, contact_id
           ORDER BY created_at DESC, id DESC
         ) AS position
    FROM public.whatsapp_appointment_drafts
)
DELETE FROM public.whatsapp_appointment_drafts d
 USING ranked r
 WHERE d.id = r.id
   AND r.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_drafts_one_pending_per_contact
  ON public.whatsapp_appointment_drafts (business_id, contact_id);
