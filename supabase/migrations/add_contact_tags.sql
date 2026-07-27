-- =====================================================================
-- Contact tags
-- =====================================================================
-- Adds contact tagging tables (used for tagging contacts in the CRM).
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Contact tags
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#00a884',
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

ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Team manages tags" ON public.tags;
CREATE POLICY "Team manages tags" ON public.tags FOR ALL TO authenticated
  USING (public.is_business_member(business_id, 'viewer'))
  WITH CHECK (public.is_business_member(business_id, 'agent'));

DROP POLICY IF EXISTS "Team manages contact tags" ON public.contact_tags;
CREATE POLICY "Team manages contact tags" ON public.contact_tags FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.contacts c
    WHERE c.id = contact_tags.contact_id AND public.is_business_member(c.business_id, 'viewer')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.contacts c
    WHERE c.id = contact_tags.contact_id AND public.is_business_member(c.business_id, 'agent')
  ));
