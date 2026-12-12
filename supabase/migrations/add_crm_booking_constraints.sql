BEGIN;
SET LOCAL search_path = public, extensions, pg_catalog;
CREATE EXTENSION IF NOT EXISTS btree_gist;


ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS crm_booking_interval_check;
ALTER TABLE public.appointments ADD CONSTRAINT crm_booking_interval_check CHECK (
  duration_minutes IN (15,30,45,60,90,120) AND booking_version > 0
  AND ends_at IS NOT NULL AND ends_at=scheduled_at+make_interval(mins=>duration_minutes)
  AND (booking_source IS NULL OR booking_source IN ('schedule','viewings','whatsapp_agent','website','widget','whatsapp','website_voice'))
  AND booking_kind IN ('showing','buyer_consultation','seller_consultation')
) NOT VALID;
ALTER TABLE public.appointments VALIDATE CONSTRAINT crm_booking_interval_check;

-- Grandfather existing overlaps. The reservation guard still checks every
-- active row, including historical and unassigned appointments.
ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS crm_booking_exclusive_agent;
ALTER TABLE public.appointments ADD CONSTRAINT crm_booking_exclusive_agent
  EXCLUDE USING gist (business_id WITH =, assigned_to WITH =, tstzrange(scheduled_at,ends_at,'[)') WITH &&)
  WHERE (booking_source IS NOT NULL AND assigned_to IS NOT NULL AND status IN ('scheduled','confirmed'));

CREATE INDEX IF NOT EXISTS crm_booking_reservation_lookup ON public.appointments (business_id,scheduled_at,ends_at)
  WHERE status IN ('scheduled','confirmed');

-- All application mutations now go through the scoped server command.
REVOKE INSERT, UPDATE, DELETE ON public.appointments, public.reschedule_requests FROM anon, authenticated;

COMMIT;
