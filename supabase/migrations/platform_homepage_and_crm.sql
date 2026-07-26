-- =====================================================================
-- Platform homepage + CRM foundation
-- =====================================================================
-- Idempotent. Safe to run repeatedly and in any order after
-- rebuild_whatsapp.sql.
--
-- 1. Lets one website be designated the platform homepage (served at "/").
-- 2. Adds the shared CRM primitives (tags, notes, custom fields, quick
--    replies, conversation assignment/status) on top of the existing
--    business_id tenancy model.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Primary website  →  served at "/"
-- ---------------------------------------------------------------------
ALTER TABLE public.websites ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT false;

-- At most one website can be the platform homepage.
CREATE UNIQUE INDEX IF NOT EXISTS idx_websites_single_primary
  ON public.websites ((is_primary))
  WHERE is_primary;

-- Setting the flag is handled by the app, but guard at the
-- database level too: promoting a site demotes every other one.
CREATE OR REPLACE FUNCTION public.enforce_single_primary_website()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.is_primary THEN
    UPDATE public.websites SET is_primary = false
     WHERE id <> NEW.id AND is_primary;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS websites_single_primary ON public.websites;
CREATE TRIGGER websites_single_primary
  BEFORE INSERT OR UPDATE OF is_primary ON public.websites
  FOR EACH ROW WHEN (NEW.is_primary)
  EXECUTE FUNCTION public.enforce_single_primary_website();

-- The homepage is rendered for anonymous visitors, so the business row and its
-- published site must be publicly readable.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE tablename = 'businesses' AND policyname = 'Public can view businesses with a published site'
  ) THEN
    CREATE POLICY "Public can view businesses with a published site"
      ON public.businesses FOR SELECT
      USING (id IN (SELECT business_id FROM public.websites WHERE is_published));
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 2. Tags  (shared by contacts and leads)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#25D366',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE INDEX IF NOT EXISTS idx_tags_business ON public.tags (business_id);

CREATE TABLE IF NOT EXISTS public.contact_tags (
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (contact_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_tags_tag ON public.contact_tags (tag_id);

-- ---------------------------------------------------------------------
-- 3. Contact enrichment: notes, custom fields, CRM columns
-- ---------------------------------------------------------------------
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS email      TEXT;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS company    TEXT;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS lead_id    UUID REFERENCES public.leads(id) ON DELETE SET NULL;

-- Shared inbox workflow (ported from wacrm's conversations model, collapsed
-- onto contacts since one contact == one WhatsApp thread here).
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS status       TEXT NOT NULL DEFAULT 'open';
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS assigned_to  UUID REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE public.contacts
    ADD CONSTRAINT contacts_status_check CHECK (status IN ('open', 'pending', 'closed'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_contacts_status   ON public.contacts (business_id, status);
CREATE INDEX IF NOT EXISTS idx_contacts_assigned ON public.contacts (assigned_to);
CREATE INDEX IF NOT EXISTS idx_contacts_lead     ON public.contacts (lead_id);

CREATE TABLE IF NOT EXISTS public.contact_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  author_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_notes_contact ON public.contact_notes (contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.custom_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text' CHECK (field_type IN ('text', 'number', 'date', 'select', 'boolean')),
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE TABLE IF NOT EXISTS public.contact_custom_values (
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  field_id UUID NOT NULL REFERENCES public.custom_fields(id) ON DELETE CASCADE,
  value TEXT,
  PRIMARY KEY (contact_id, field_id)
);

-- ---------------------------------------------------------------------
-- 4. Quick replies (saved snippets for the inbox composer)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quick_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  shortcut TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, shortcut)
);

CREATE INDEX IF NOT EXISTS idx_quick_replies_business ON public.quick_replies (business_id);

-- ---------------------------------------------------------------------
-- 5. Row level security
-- ---------------------------------------------------------------------
ALTER TABLE public.tags                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_tags          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_notes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_fields         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_custom_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quick_replies         ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  -- Tables that carry business_id directly.
  FOREACH t IN ARRAY ARRAY['tags', 'contact_notes', 'custom_fields', 'quick_replies'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Owner manages ' || t, t);
    EXECUTE format($f$
      CREATE POLICY %I ON public.%I FOR ALL TO authenticated
        USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
        WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
    $f$, 'Owner manages ' || t, t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Owner manages contact_tags" ON public.contact_tags;
CREATE POLICY "Owner manages contact_tags" ON public.contact_tags FOR ALL TO authenticated
  USING (contact_id IN (
    SELECT c.id FROM public.contacts c
     JOIN public.businesses b ON b.id = c.business_id
    WHERE b.user_id = auth.uid()))
  WITH CHECK (contact_id IN (
    SELECT c.id FROM public.contacts c
     JOIN public.businesses b ON b.id = c.business_id
    WHERE b.user_id = auth.uid()));

DROP POLICY IF EXISTS "Owner manages contact_custom_values" ON public.contact_custom_values;
CREATE POLICY "Owner manages contact_custom_values" ON public.contact_custom_values FOR ALL TO authenticated
  USING (contact_id IN (
    SELECT c.id FROM public.contacts c
     JOIN public.businesses b ON b.id = c.business_id
    WHERE b.user_id = auth.uid()))
  WITH CHECK (contact_id IN (
    SELECT c.id FROM public.contacts c
     JOIN public.businesses b ON b.id = c.business_id
    WHERE b.user_id = auth.uid()));

-- ---------------------------------------------------------------------
-- 6. Backfill
-- ---------------------------------------------------------------------
-- Link existing WhatsApp contacts to their matching lead record so the two
-- people-lists become one (phone numbers are already digits-only).
UPDATE public.contacts c
   SET lead_id = l.id
  FROM public.leads l
 WHERE l.business_id = c.business_id
   AND c.lead_id IS NULL
   AND regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g') = c.phone_number
   AND regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g') <> '';

-- Promote a sensible default homepage: the first published site, if none set.
UPDATE public.websites
   SET is_primary = true
 WHERE id = (
   SELECT id FROM public.websites
    WHERE is_published AND NOT EXISTS (SELECT 1 FROM public.websites w2 WHERE w2.is_primary)
    ORDER BY created_at
    LIMIT 1
 );
