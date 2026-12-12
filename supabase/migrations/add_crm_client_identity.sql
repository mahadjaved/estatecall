BEGIN;

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS identity_status text NOT NULL DEFAULT 'established'
  CHECK (identity_status IN ('established', 'provisional'));
CREATE UNIQUE INDEX IF NOT EXISTS leads_business_identity_key ON public.leads (business_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_business_identity_key ON public.contacts (business_id, id);

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS lead_id uuid;
ALTER TABLE public.chat_logs ADD COLUMN IF NOT EXISTS lead_id uuid;
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS crm_contact_id uuid;
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS crm_website_session_id uuid;
ALTER TABLE public.appointments ADD CONSTRAINT crm_appointment_contact_fk
  FOREIGN KEY (business_id, crm_contact_id) REFERENCES public.contacts(business_id, id) ON DELETE SET NULL (crm_contact_id);

-- Keep historical snapshots and detach explicit links when a client is deleted.
ALTER TABLE public.appointments ADD CONSTRAINT crm_appointment_lead_fk
  FOREIGN KEY (business_id, lead_id) REFERENCES public.leads(business_id, id) ON DELETE SET NULL (lead_id);
ALTER TABLE public.chat_logs ADD CONSTRAINT crm_transcript_lead_fk
  FOREIGN KEY (business_id, lead_id) REFERENCES public.leads(business_id, id) ON DELETE SET NULL (lead_id);
-- The older single-column contact FK is retained for compatibility. Clear any
-- inconsistent link before enforcing the agency boundary on new links.
UPDATE public.contacts c SET lead_id = NULL WHERE lead_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.leads l WHERE l.id = c.lead_id AND l.business_id = c.business_id);
ALTER TABLE public.contacts ADD CONSTRAINT crm_contact_lead_fk
  FOREIGN KEY (business_id, lead_id) REFERENCES public.leads(business_id, id) ON DELETE SET NULL (lead_id);

CREATE TABLE public.client_identities (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('whatsapp_contact', 'phone', 'email')),
  normalized_value text NOT NULL,
  lead_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, kind, normalized_value),
  FOREIGN KEY (business_id, lead_id) REFERENCES public.leads(business_id, id) ON DELETE CASCADE
);

CREATE TABLE public.crm_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  lead_id uuid,
  source text NOT NULL CHECK (source IN ('manual', 'whatsapp', 'website', 'website_voice')),
  external_event_id text NOT NULL,
  contact_id uuid,
  session_id uuid,
  listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  claimed_profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, source, external_event_id),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, lead_id) REFERENCES public.leads(business_id, id) ON DELETE SET NULL (lead_id),
  FOREIGN KEY (business_id, contact_id) REFERENCES public.contacts(business_id, id) ON DELETE SET NULL (contact_id)
);
CREATE INDEX ON public.crm_inquiries (business_id, lead_id, created_at DESC);
CREATE INDEX ON public.crm_inquiries (business_id, source, session_id) WHERE session_id IS NOT NULL;

CREATE TABLE public.crm_identity_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  inquiry_id uuid,
  legacy_kind text CHECK (legacy_kind IN ('viewing', 'transcript')),
  legacy_id uuid,
  candidate_ids uuid[] NOT NULL DEFAULT '{}',
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'linked', 'dismissed')),
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, inquiry_id) REFERENCES public.crm_inquiries(business_id, id) ON DELETE CASCADE,
  CHECK ((inquiry_id IS NOT NULL AND legacy_id IS NULL AND legacy_kind IS NULL)
    OR (inquiry_id IS NULL AND legacy_id IS NOT NULL AND legacy_kind IS NOT NULL))
);
CREATE UNIQUE INDEX ON public.crm_identity_reviews (business_id, inquiry_id) WHERE status = 'open' AND inquiry_id IS NOT NULL;
CREATE UNIQUE INDEX ON public.crm_identity_reviews (business_id, legacy_kind, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE INDEX ON public.crm_identity_reviews (business_id, status, created_at DESC, id DESC);

CREATE TABLE public.crm_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  lead_id uuid,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  event_key text NOT NULL,
  kind text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, event_key),
  FOREIGN KEY (business_id, lead_id) REFERENCES public.leads(business_id, id) ON DELETE SET NULL (lead_id)
);
CREATE INDEX ON public.crm_activities (business_id, lead_id, created_at DESC);
CREATE INDEX ON public.appointments (business_id, lead_id, scheduled_at DESC) WHERE lead_id IS NOT NULL;
CREATE INDEX ON public.chat_logs (business_id, lead_id, created_at DESC) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_contacts_lead_lookup ON public.contacts (business_id, lead_id);

ALTER TABLE public.client_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_identity_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_identities, public.crm_inquiries, public.crm_identity_reviews, public.crm_activities FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.client_identities, public.crm_inquiries, public.crm_identity_reviews, public.crm_activities TO service_role;
GRANT SELECT ON public.crm_inquiries, public.crm_activities TO authenticated;
CREATE POLICY crm_inquiry_client_read ON public.crm_inquiries FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'clients', 'view')
    AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id AND l.business_id = crm_inquiries.business_id));
CREATE POLICY crm_activity_client_read ON public.crm_activities FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'clients', 'view')
    AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id AND l.business_id = crm_activities.business_id));

INSERT INTO public.client_identities (business_id, kind, normalized_value, lead_id)
SELECT business_id, 'whatsapp_contact', id::text, lead_id FROM public.contacts WHERE lead_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- A claimed phone without an international prefix is kept as entered. It is
-- never guessed to be from a particular country. WhatsApp supplies the prefix.
CREATE FUNCTION public.crm_phone_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN trim(value) ~ '^\+[1-9][0-9 ().-]+$'
    AND regexp_replace(value, '[^0-9]', '', 'g') ~ '^[1-9][0-9]{6,14}$'
    THEN regexp_replace(value, '[^0-9]', '', 'g') END
$$;

CREATE INDEX crm_leads_email_match ON public.leads (business_id, lower(trim(email))) WHERE email IS NOT NULL;
CREATE INDEX crm_leads_phone_match ON public.leads (business_id, public.crm_phone_key(phone)) WHERE phone IS NOT NULL;

CREATE FUNCTION public.crm_resolve_client(
  p_business uuid, p_source text, p_event text, p_profile jsonb,
  p_contact uuid DEFAULT NULL, p_session uuid DEFAULT NULL,
  p_listing uuid DEFAULT NULL, p_actor uuid DEFAULT NULL,
  p_existing uuid DEFAULT NULL, p_trust_phone boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  inquiry public.crm_inquiries;
  contact public.contacts;
  client uuid;
  candidates uuid[];
  review uuid;
  created boolean := false;
  client_name text := nullif(trim(p_profile->>'name'), '');
  client_email text := nullif(trim(p_profile->>'email'), '');
  client_phone text := nullif(trim(p_profile->>'phone'), '');
  trusted_phone text;
  phone_owner uuid;
  linked_by_phone boolean := false;
  listing uuid;
BEGIN
  IF p_source NOT IN ('manual','whatsapp','website','website_voice')
     OR p_event IS NULL OR length(p_event) NOT BETWEEN 1 AND 256
     OR (p_source = 'whatsapp') <> (p_contact IS NOT NULL) THEN
    RAISE EXCEPTION 'invalid_inquiry' USING ERRCODE = '22023';
  END IF;
  -- Lock the agency before any row locks, consistently across CRM operations.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:' || p_business::text, 0));
  IF p_listing IS NOT NULL THEN
    SELECT id INTO listing FROM public.listings WHERE id = p_listing AND business_id = p_business;
  END IF;
  IF p_contact IS NOT NULL THEN
    SELECT * INTO STRICT contact FROM public.contacts WHERE id = p_contact AND business_id = p_business FOR UPDATE;
    client_phone := CASE WHEN contact.phone_number IS NOT NULL THEN '+' || contact.phone_number END;
    trusted_phone := CASE WHEN p_trust_phone THEN public.crm_phone_key(client_phone) END;
    client_name := coalesce(client_name, nullif(trim(contact.name), ''), nullif(trim(contact.wa_username), ''));
  END IF;

  SELECT * INTO inquiry FROM public.crm_inquiries
    WHERE business_id = p_business AND source = p_source AND external_event_id = p_event;
  IF inquiry.id IS NOT NULL THEN
    -- An existing session can enrich its own provisional details only while
    -- an agent has never edited them. The submitted values remain on the inquiry.
    IF p_source IN ('website', 'website_voice') AND inquiry.lead_id IS NOT NULL THEN
      UPDATE public.leads SET
        name = CASE WHEN name = 'Website inquiry' THEN coalesce(client_name, name) ELSE name END,
        email = coalesce(email, client_email), phone = coalesce(phone, client_phone),
        notes = coalesce(notes, nullif(trim(p_profile->>'notes'), ''))
        WHERE business_id = p_business AND id = inquiry.lead_id AND identity_status = 'provisional' AND version = 1
          AND NOT EXISTS (SELECT 1 FROM public.crm_identity_reviews WHERE inquiry_id = inquiry.id AND status = 'linked');
    END IF;
    IF p_source <> 'manual' THEN
      UPDATE public.crm_inquiries SET claimed_profile = claimed_profile || jsonb_strip_nulls(p_profile)
        WHERE id = inquiry.id;
      SELECT coalesce(array_agg(id ORDER BY id),'{}') INTO candidates FROM (
        SELECT l.id FROM public.leads l WHERE l.business_id=p_business AND l.id IS DISTINCT FROM inquiry.lead_id
          AND ((client_email IS NOT NULL AND lower(trim(l.email))=lower(client_email))
            OR public.crm_phone_key(l.phone)=public.crm_phone_key(client_phone))
        ORDER BY l.id LIMIT 20
      ) matches;
      IF cardinality(candidates)>0 AND NOT EXISTS (
        SELECT 1 FROM public.crm_identity_reviews WHERE inquiry_id=inquiry.id AND status <> 'open'
      ) THEN
        INSERT INTO public.crm_identity_reviews (business_id,inquiry_id,candidate_ids,reason)
          VALUES (p_business,inquiry.id,candidates,'Matching contact details need review')
          ON CONFLICT (business_id,inquiry_id) WHERE status='open' AND inquiry_id IS NOT NULL DO NOTHING;
      END IF;
    END IF;
    SELECT id INTO review FROM public.crm_identity_reviews WHERE inquiry_id = inquiry.id AND status = 'open';
    RETURN jsonb_build_object('lead_id', inquiry.lead_id, 'inquiry_id', inquiry.id,
      'resolution', CASE WHEN review IS NULL THEN 'replayed' ELSE 'needs_review' END, 'review_id', review, 'created', false);
  END IF;

  client := coalesce(p_existing, contact.lead_id);
  IF client IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.leads WHERE business_id = p_business AND id = client
  ) THEN RAISE EXCEPTION 'client_not_found' USING ERRCODE = 'P0002'; END IF;

  SELECT lead_id INTO phone_owner FROM public.client_identities
    WHERE business_id = p_business AND kind = 'phone' AND normalized_value = trusted_phone;
  IF client IS NULL AND p_contact IS NOT NULL THEN
    SELECT lead_id INTO client FROM public.client_identities
      WHERE business_id = p_business AND kind = 'whatsapp_contact' AND normalized_value = p_contact::text;
    linked_by_phone := client IS NULL AND phone_owner IS NOT NULL;
    client := coalesce(client, phone_owner);
  END IF;
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO candidates FROM (
    SELECT l.id FROM public.leads l WHERE l.business_id = p_business AND l.id IS DISTINCT FROM client
      AND ((client_email IS NOT NULL AND lower(trim(l.email)) = lower(client_email))
        OR (public.crm_phone_key(client_phone) IS NOT NULL AND public.crm_phone_key(l.phone) = public.crm_phone_key(client_phone))
        OR l.id = phone_owner)
    ORDER BY l.id LIMIT 20
  ) matches;

  IF linked_by_phone AND cardinality(candidates) > 0 THEN
    candidates := array_append(candidates,phone_owner);
    client := NULL;
  END IF;

  IF client IS NULL THEN
    INSERT INTO public.leads (business_id, name, email, phone, source, notes, created_by, assigned_to, identity_status)
    VALUES (p_business, coalesce(client_name, CASE WHEN p_source = 'whatsapp' THEN 'WhatsApp Lead' ELSE 'Website inquiry' END),
      client_email, client_phone, coalesce(nullif(trim(p_profile->>'source'), ''), p_source),
      nullif(trim(p_profile->>'notes'), ''), p_actor, contact.assigned_to,
      CASE WHEN p_source IN ('website','website_voice') OR cardinality(candidates) > 0 THEN 'provisional' ELSE 'established' END)
    RETURNING id INTO client;
    created := true;
  END IF;
  IF p_contact IS NOT NULL THEN
    UPDATE public.contacts SET lead_id = client WHERE business_id = p_business AND id = p_contact;
    INSERT INTO public.client_identities (business_id, kind, normalized_value, lead_id)
      VALUES (p_business, 'whatsapp_contact', p_contact::text, client) ON CONFLICT DO NOTHING;
    IF trusted_phone IS NOT NULL AND cardinality(candidates) = 0 THEN
      INSERT INTO public.client_identities (business_id, kind, normalized_value, lead_id)
        VALUES (p_business, 'phone', trusted_phone, client) ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  INSERT INTO public.crm_inquiries (business_id, lead_id, source, external_event_id, contact_id, session_id, listing_id, claimed_profile)
    VALUES (p_business, client, p_source, p_event, p_contact, p_session, listing, p_profile)
    RETURNING * INTO inquiry;
  IF cardinality(candidates) > 0 THEN
    INSERT INTO public.crm_identity_reviews (business_id, inquiry_id, candidate_ids, reason)
      VALUES (p_business, inquiry.id, candidates, 'Matching contact details need review')
      RETURNING id INTO review;
  END IF;
  IF p_source='website' AND p_session IS NOT NULL THEN
    UPDATE public.chat_logs SET lead_id=client
      WHERE business_id=p_business AND public_session_id=p_session AND lead_id IS NULL;
    UPDATE public.appointments SET lead_id=client
      WHERE business_id=p_business AND crm_website_session_id=p_session AND lead_id IS NULL;
  END IF;
  RETURN jsonb_build_object('lead_id', client, 'inquiry_id', inquiry.id, 'review_id', review, 'created', created,
    'resolution', CASE WHEN review IS NOT NULL THEN 'needs_review' WHEN created THEN 'created' ELSE 'linked' END);
END $$;
REVOKE ALL ON FUNCTION public.crm_resolve_client(uuid,text,text,jsonb,uuid,uuid,uuid,uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_resolve_client(uuid,text,text,jsonb,uuid,uuid,uuid,uuid,uuid,boolean) TO service_role;

CREATE FUNCTION public.crm_link_transcript() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.public_session_id IS NOT NULL AND NEW.lead_id IS NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:' || NEW.business_id::text, 0));
    SELECT i.lead_id INTO NEW.lead_id FROM public.crm_inquiries i WHERE i.business_id=NEW.business_id
      AND i.source='website' AND i.external_event_id=NEW.public_session_id::text;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_link_transcript BEFORE INSERT ON public.chat_logs FOR EACH ROW EXECUTE FUNCTION public.crm_link_transcript();

CREATE FUNCTION public.crm_link_viewing() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.crm_contact_id IS NOT NULL OR NEW.crm_website_session_id IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:' || NEW.business_id::text, 0));
    IF NEW.crm_contact_id IS NOT NULL THEN
      SELECT lead_id INTO NEW.lead_id FROM public.contacts WHERE business_id=NEW.business_id AND id=NEW.crm_contact_id;
    ELSE
      SELECT lead_id INTO NEW.lead_id FROM public.crm_inquiries
        WHERE business_id=NEW.business_id AND source='website' AND external_event_id=NEW.crm_website_session_id::text;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_link_viewing BEFORE INSERT ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.crm_link_viewing();

-- The channel resolver may refresh provider labels on unlinked contacts. Once
-- linked, CRM profile edits own the display name and email.
UPDATE public.contacts c SET name=l.name,email=l.email FROM public.leads l
  WHERE c.business_id=l.business_id AND c.lead_id=l.id
    AND (c.name IS DISTINCT FROM l.name OR c.email IS DISTINCT FROM l.email);

CREATE OR REPLACE FUNCTION public.resolve_whatsapp_contact(
  p_business_id uuid, p_phone text, p_user_id text, p_username text, p_name text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  by_user public.contacts%ROWTYPE;
  by_phone public.contacts%ROWTYPE;
  resolved public.contacts%ROWTYPE;
BEGIN
  -- Identity linking is rare. Serialize it per business so two different
  -- WhatsApp IDs cannot both claim the same existing phone-only contact.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('whatsapp-identity:' || p_business_id::text, 0)
  );
  SELECT * INTO by_user FROM public.contacts
    WHERE business_id = p_business_id AND wa_user_id = p_user_id FOR UPDATE;
  IF p_phone IS NOT NULL THEN
    SELECT * INTO by_phone FROM public.contacts
      WHERE business_id = p_business_id AND phone_number = p_phone FOR UPDATE;
  END IF;
  IF (by_user.id IS NOT NULL AND by_phone.id IS NOT NULL AND by_user.id <> by_phone.id)
    OR (by_phone.wa_user_id IS NOT NULL AND by_phone.wa_user_id <> p_user_id) THEN
    RETURN jsonb_build_object('contact', NULL, 'created', false);
  END IF;

  IF coalesce(by_user.id, by_phone.id) IS NOT NULL THEN
    UPDATE public.contacts SET
      wa_user_id = p_user_id,
      phone_number = coalesce(phone_number, p_phone),
      wa_username = coalesce(p_username, wa_username),
      name = CASE WHEN lead_id IS NULL THEN coalesce(p_name, name) ELSE name END
      WHERE id = coalesce(by_user.id, by_phone.id) AND business_id = p_business_id
      RETURNING * INTO resolved;
    RETURN jsonb_build_object('contact', to_jsonb(resolved), 'created', false);
  END IF;

  INSERT INTO public.contacts (business_id, phone_number, wa_user_id, wa_username, name)
    VALUES (p_business_id, p_phone, p_user_id, p_username, p_name)
    RETURNING * INTO resolved;
  RETURN jsonb_build_object('contact', to_jsonb(resolved), 'created', true);
END
$$;

REVOKE ALL ON FUNCTION public.resolve_whatsapp_contact(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_whatsapp_contact(uuid, text, text, text, text) TO service_role;

COMMIT;
