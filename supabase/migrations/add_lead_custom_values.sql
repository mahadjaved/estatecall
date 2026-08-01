-- Custom field values for leads (the Clients page).
--
-- `contact_custom_values` already existed, but its FK points at `contacts` —
-- the WhatsApp CRM's table. The Clients page reads `leads`, a different table,
-- so there was no way to store a custom field value against a client at all:
-- the catalogue could be managed but never filled in.
--
-- A parallel table keeps the existing contact-scoped values untouched rather
-- than repointing a foreign key other features may rely on. The field
-- catalogue (`custom_fields`) stays shared, so a field defined once is
-- available on both sides.

CREATE TABLE IF NOT EXISTS public.lead_custom_values (
  lead_id  UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  field_id UUID NOT NULL REFERENCES public.custom_fields(id) ON DELETE CASCADE,
  value    TEXT,
  PRIMARY KEY (lead_id, field_id)
);

CREATE INDEX IF NOT EXISTS idx_lead_custom_values_lead ON public.lead_custom_values (lead_id);

ALTER TABLE public.lead_custom_values ENABLE ROW LEVEL SECURITY;

-- Access mirrors the `leads` table itself: whoever may see or edit the client
-- may see or edit its custom values. Scoped through the parent row so the
-- policy cannot drift from the lead's own permissions.
DROP POLICY IF EXISTS lead_custom_values_select ON public.lead_custom_values;
CREATE POLICY lead_custom_values_select ON public.lead_custom_values FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.id = lead_id
      AND public.has_business_permission(l.business_id, 'clients', 'view')
  ));

DROP POLICY IF EXISTS lead_custom_values_write ON public.lead_custom_values;
CREATE POLICY lead_custom_values_write ON public.lead_custom_values FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.id = lead_id
      AND public.has_business_permission(l.business_id, 'clients', 'full')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.id = lead_id
      AND public.has_business_permission(l.business_id, 'clients', 'full')
  ));
