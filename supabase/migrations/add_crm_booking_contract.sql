BEGIN;

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 45,
  ADD COLUMN IF NOT EXISTS booking_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS booking_source text,
  ADD COLUMN IF NOT EXISTS booking_kind text NOT NULL DEFAULT 'showing',
  ADD COLUMN IF NOT EXISTS booking_outcome text,
  ADD COLUMN IF NOT EXISTS listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS booking_opportunity_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.appointments'::regclass AND conname='crm_booking_opportunity_fk') THEN
    ALTER TABLE public.appointments ADD CONSTRAINT crm_booking_opportunity_fk
      FOREIGN KEY (business_id, booking_opportunity_id) REFERENCES public.crm_opportunities(business_id,id)
      ON DELETE SET NULL (booking_opportunity_id);
  END IF;
END;
$$;

UPDATE public.appointments SET ends_at=scheduled_at+interval '45 minutes' WHERE ends_at IS NULL;
ALTER TABLE public.reschedule_requests
  ADD COLUMN IF NOT EXISTS appointment_version integer,
  ADD COLUMN IF NOT EXISTS timezone text;

CREATE TABLE IF NOT EXISTS public.crm_booking_settings (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  opens_at time NOT NULL DEFAULT '00:00',
  closes_at time NOT NULL DEFAULT '24:00',
  timezone text NOT NULL DEFAULT 'UTC',
  exclusive_listings boolean NOT NULL DEFAULT false,
  CHECK (opens_at < closes_at)
);

-- An updated row serializes conflicting writes even under stricter isolation.
CREATE TABLE IF NOT EXISTS public.crm_booking_locks (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  stamp timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS public.crm_booking_commands (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  scope text NOT NULL,
  request_id text NOT NULL,
  payload jsonb NOT NULL,
  appointment_id uuid REFERENCES public.appointments(id) ON DELETE RESTRICT,
  PRIMARY KEY (business_id, scope, request_id)
);

CREATE TABLE IF NOT EXISTS public.crm_booking_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE RESTRICT,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  appointment_version integer NOT NULL,
  channel text NOT NULL CHECK (channel IN ('internal', 'email', 'whatsapp')),
  event text NOT NULL,
  payload jsonb NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','accepted','failed','uncertain','skipped')),
  provider_id text,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (appointment_id, appointment_version, channel)
);
CREATE INDEX IF NOT EXISTS crm_booking_outbox_pending ON public.crm_booking_outbox (state, created_at);

CREATE TABLE IF NOT EXISTS public.crm_booking_portal_tokens (
  token_hash text PRIMARY KEY,
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS crm_booking_portal_appointment ON public.crm_booking_portal_tokens (appointment_id);

ALTER TABLE public.crm_booking_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_booking_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_booking_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_booking_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_booking_portal_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_booking_settings, public.crm_booking_locks, public.crm_booking_commands,
  public.crm_booking_outbox, public.crm_booking_portal_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_booking_settings, public.crm_booking_locks,
  public.crm_booking_commands, public.crm_booking_outbox, public.crm_booking_portal_tokens TO service_role;

COMMIT;
