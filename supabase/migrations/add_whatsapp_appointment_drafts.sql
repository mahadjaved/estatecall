-- Appointment draft for WhatsApp YES/NO confirmation flow
-- Stores pending booking data until user confirms

CREATE TABLE IF NOT EXISTS public.whatsapp_appointment_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_drafts_business ON public.whatsapp_appointment_drafts (business_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_drafts_contact ON public.whatsapp_appointment_drafts (contact_id, created_at DESC);

-- There can be only one active draft for a contact. Clean up any rows left by
-- older delete-then-insert code before adding the idempotent uniqueness guard.
DELETE FROM public.whatsapp_appointment_drafts older
USING public.whatsapp_appointment_drafts newer
WHERE older.business_id = newer.business_id
  AND older.contact_id = newer.contact_id
  AND (older.created_at, older.id) < (newer.created_at, newer.id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_drafts_business_contact
  ON public.whatsapp_appointment_drafts (business_id, contact_id);

ALTER TABLE public.whatsapp_appointment_drafts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner manages whatsapp_appointment_drafts" ON public.whatsapp_appointment_drafts;
CREATE POLICY "Owner manages whatsapp_appointment_drafts" ON public.whatsapp_appointment_drafts FOR ALL TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
  WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS "Public manages whatsapp_appointment_drafts" ON public.whatsapp_appointment_drafts;
CREATE POLICY "Public manages whatsapp_appointment_drafts" ON public.whatsapp_appointment_drafts FOR ALL USING (true) WITH CHECK (true);

-- Allow anon for webhook path (service role bypasses RLS anyway)
DROP POLICY IF EXISTS whatsapp_drafts_anon_all ON public.whatsapp_appointment_drafts;
CREATE POLICY whatsapp_drafts_anon_all ON public.whatsapp_appointment_drafts FOR ALL TO anon USING (true) WITH CHECK (true);
