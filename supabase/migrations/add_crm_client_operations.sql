BEGIN;

CREATE FUNCTION public.crm_save_client_profile(
  p_business uuid, p_actor uuid, p_owner boolean, p_lead uuid, p_contact uuid,
  p_version integer, p_patch jsonb, p_contact_patch jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  client public.leads;
  contact public.contacts;
  client_id uuid := p_lead;
  result jsonb;
  candidates uuid[];
  review uuid;
  inquiry uuid;
  open_assignments uuid[];
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:' || p_business::text, 0));
  IF p_contact IS NOT NULL THEN
    SELECT * INTO contact FROM public.contacts c WHERE c.business_id = p_business AND c.id = p_contact FOR UPDATE;
    IF contact.id IS NULL OR (NOT p_owner AND contact.assigned_to IS DISTINCT FROM p_actor) THEN
      RAISE EXCEPTION 'contact_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF p_patch <> '{}' AND contact.lead_id IS NULL THEN
      result := public.crm_resolve_client(p_business,'whatsapp','contact:' || p_contact::text,'{}',p_contact);
      client_id := (result->>'lead_id')::uuid;
    ELSE
      client_id := contact.lead_id;
    END IF;
  END IF;

  IF p_patch <> '{}' THEN
    SELECT * INTO client FROM public.leads l WHERE l.business_id = p_business AND l.id = client_id FOR UPDATE;
    IF client.id IS NULL OR (p_contact IS NULL AND NOT p_owner AND
      client.created_by IS DISTINCT FROM p_actor AND client.assigned_to IS DISTINCT FROM p_actor) THEN
      RAISE EXCEPTION 'client_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF p_version IS NOT NULL AND p_version <> client.version THEN
      RETURN jsonb_build_object('conflict','stale_profile');
    END IF;
    IF p_patch ? 'name' AND nullif(trim(p_patch->>'name'), '') IS NULL THEN
      RAISE EXCEPTION 'name_required' USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO candidates FROM (
      SELECT l.id FROM public.leads l WHERE l.business_id = p_business AND l.id <> client.id
        AND (((p_patch->>'email') IS DISTINCT FROM client.email AND lower(trim(l.email)) = lower(trim(p_patch->>'email')))
          OR ((p_patch->>'phone') IS DISTINCT FROM client.phone AND public.crm_phone_key(l.phone) = public.crm_phone_key(p_patch->>'phone'))
          OR EXISTS (SELECT 1 FROM public.client_identities ci WHERE ci.business_id = p_business AND ci.lead_id = l.id
            AND ci.kind = 'phone' AND ci.normalized_value = public.crm_phone_key(p_patch->>'phone')
            AND (p_patch->>'phone') IS DISTINCT FROM client.phone))
      ORDER BY l.id LIMIT 20
    ) matches;
    IF cardinality(candidates) > 0 THEN
      INSERT INTO public.crm_inquiries (business_id, lead_id, source, external_event_id, claimed_profile)
      VALUES (p_business,client.id,'manual','profile:' || client.id || ':' || md5(p_patch::text),p_patch)
      ON CONFLICT (business_id,source,external_event_id) DO UPDATE SET claimed_profile = EXCLUDED.claimed_profile
      RETURNING id INTO inquiry;
      INSERT INTO public.crm_identity_reviews (business_id,inquiry_id,candidate_ids,reason)
      VALUES (p_business,inquiry,candidates,'Profile edit overlaps an existing client')
      ON CONFLICT (business_id,inquiry_id) WHERE status = 'open' AND inquiry_id IS NOT NULL
      DO UPDATE SET candidate_ids=EXCLUDED.candidate_ids RETURNING id INTO review;
      RETURN jsonb_build_object('conflict','identity_review', 'review_id',review);
    END IF;
    UPDATE public.leads SET
      name = CASE WHEN p_patch ? 'name' THEN trim(p_patch->>'name') ELSE name END,
      email = CASE WHEN p_patch ? 'email' THEN nullif(trim(p_patch->>'email'), '') ELSE email END,
      phone = CASE WHEN p_patch ? 'phone' THEN nullif(trim(p_patch->>'phone'), '') ELSE phone END,
      notes = CASE WHEN p_patch ? 'notes' THEN nullif(trim(p_patch->>'notes'), '') ELSE notes END,
      version = version + 1
    WHERE business_id = p_business AND id = client_id RETURNING * INTO client;
    UPDATE public.contacts SET name = client.name, email = client.email
      WHERE business_id = p_business AND lead_id = client.id AND (p_patch ? 'name' OR p_patch ? 'email');
    INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind)
      VALUES (p_business,client.id,p_actor,'profile:' || client.id || ':' || client.version,
        CASE WHEN p_patch ? 'notes' THEN 'notes_updated' ELSE 'profile_updated' END);
  END IF;

  IF p_contact IS NOT NULL THEN
    UPDATE public.contacts SET
      company = CASE WHEN p_contact_patch ? 'company' THEN nullif(trim(p_contact_patch->>'company'), '') ELSE company END,
      status = coalesce(p_contact_patch->>'status', status),
      bot_status = coalesce(p_contact_patch->>'bot_status', bot_status),
      closed_at = CASE WHEN p_contact_patch->>'status' = 'closed' THEN now()
                       WHEN p_contact_patch->>'status' = 'open' THEN NULL ELSE closed_at END
    WHERE business_id = p_business AND id = p_contact RETURNING * INTO contact;
    IF p_contact_patch->>'status' = 'closed' THEN
      UPDATE public.chat_assignments SET closed_at = contact.closed_at
        WHERE business_id = p_business AND contact_id = p_contact AND closed_at IS NULL;
    END IF;
  END IF;
  RETURN jsonb_build_object('lead', to_jsonb(client), 'contact', to_jsonb(contact));
END $$;

CREATE FUNCTION public.crm_assign_client(p_business uuid,p_lead uuid,p_assignee uuid,p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE old_assignee uuid;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:' || p_business::text, 0));
  IF p_assignee IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_members WHERE business_id=p_business AND user_id=p_assignee
      AND role <> 'owner' AND is_active AND permissions->>'clients'='full'
  ) THEN RAISE EXCEPTION 'ineligible_assignee' USING ERRCODE='22023'; END IF;
  SELECT assigned_to INTO STRICT old_assignee FROM public.leads
    WHERE business_id=p_business AND id=p_lead FOR UPDATE;
  IF old_assignee IS NOT DISTINCT FROM p_assignee THEN RETURN true; END IF;
  UPDATE public.leads SET assigned_to=p_assignee WHERE business_id=p_business AND id=p_lead;
  INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind,detail)
    VALUES (p_business,p_lead,p_actor,'assignment:' || gen_random_uuid(),'client_assignment',p_assignee::text);
  RETURN true;
END $$;

CREATE FUNCTION public.crm_assign_chat(
  p_business uuid,p_contact uuid,p_assignee uuid,p_source text,p_actor uuid,
  p_listing uuid,p_summary text
) RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE c public.contacts; assignment uuid; stamp timestamptz := now();
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:' || p_business::text, 0));
  IF p_source NOT IN ('manual','ai_round_robin','ai_fixed','ai_rule') OR NOT EXISTS (
    SELECT 1 FROM public.business_members WHERE business_id=p_business AND user_id=p_assignee
      AND role <> 'owner' AND is_active AND permissions->>'whatsapp'='full'
  ) THEN RETURN false; END IF;
  IF p_listing IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.listings WHERE business_id=p_business AND id=p_listing
  ) THEN RETURN false; END IF;
  SELECT * INTO c FROM public.contacts WHERE business_id=p_business AND id=p_contact FOR UPDATE;
  IF c.id IS NULL THEN RETURN false; END IF;
  IF c.assigned_to=p_assignee AND c.status <> 'closed' THEN RETURN true; END IF;
  UPDATE public.contacts SET assigned_to=p_assignee, assigned_at=stamp, assignment_source=p_source,
    assignment_listing_id=p_listing, ai_handoff_summary=p_summary, status='pending',
    bot_status='paused', ai_autoreply_disabled=true, closed_at=NULL
    WHERE business_id=p_business AND id=p_contact;
  UPDATE public.chat_assignments SET closed_at=stamp
    WHERE business_id=p_business AND contact_id=p_contact AND closed_at IS NULL;
  INSERT INTO public.chat_assignments (business_id,contact_id,assigned_to,assigned_by,source,listing_id,assigned_at)
    VALUES (p_business,p_contact,p_assignee,p_actor,p_source,p_listing,stamp) RETURNING id INTO assignment;
  IF c.lead_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.business_members WHERE business_id=p_business AND user_id=p_assignee
      AND is_active AND permissions->>'clients'='full') THEN
      PERFORM public.crm_assign_client(p_business,c.lead_id,p_assignee,p_actor);
    END IF;
    INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind,detail)
      VALUES (p_business,c.lead_id,p_actor,'chat-assignment:' || assignment,'conversation_assignment',p_assignee::text);
  END IF;
  INSERT INTO public.notifications (business_id,recipient_user_id,type,title,description,ref_id,is_read)
    VALUES (p_business,p_assignee,'whatsapp','New WhatsApp chat assigned',
      CASE WHEN p_source='manual' THEN 'The workspace owner transferred a chat to you.' ELSE 'AI transferred a chat to you.' END,
      p_contact,false);
  RETURN true;
END $$;

-- Legacy history without an explicit trusted reference is reviewed by an owner.
INSERT INTO public.crm_identity_reviews (business_id,legacy_kind,legacy_id,reason)
SELECT business_id,'viewing',id,'Unlinked legacy viewing' FROM public.appointments WHERE lead_id IS NULL
UNION ALL
SELECT business_id,'transcript',id,'Unlinked legacy transcript' FROM public.chat_logs WHERE lead_id IS NULL
ON CONFLICT DO NOTHING;

CREATE FUNCTION public.crm_review_identity(p_business uuid,p_review uuid,p_actor uuid,p_lead uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE r public.crm_identity_reviews; i public.crm_inquiries;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:' || p_business::text, 0));
  SELECT * INTO r FROM public.crm_identity_reviews WHERE business_id=p_business AND id=p_review FOR UPDATE;
  IF r.id IS NULL OR r.status <> 'open' THEN RETURN false; END IF;
  IF p_lead IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.leads WHERE business_id=p_business AND id=p_lead)
      THEN RAISE EXCEPTION 'client_not_found' USING ERRCODE='P0002'; END IF;
    IF r.legacy_kind='viewing' THEN
      UPDATE public.appointments SET lead_id=p_lead WHERE business_id=p_business AND id=r.legacy_id AND lead_id IS NULL;
      IF NOT FOUND THEN RETURN false; END IF;
    ELSIF r.legacy_kind='transcript' THEN
      UPDATE public.chat_logs SET lead_id=p_lead WHERE business_id=p_business AND id=r.legacy_id AND lead_id IS NULL;
      IF NOT FOUND THEN RETURN false; END IF;
    ELSE
      SELECT * INTO STRICT i FROM public.crm_inquiries WHERE id=r.inquiry_id AND business_id=p_business;
      IF i.external_event_id LIKE 'profile:%' THEN RETURN false; END IF;
      IF i.contact_id IS NOT NULL THEN
        UPDATE public.contacts SET lead_id=p_lead WHERE business_id=p_business AND id=i.contact_id AND lead_id=i.lead_id;
        IF NOT FOUND THEN RETURN false; END IF;
        UPDATE public.client_identities SET lead_id=p_lead WHERE business_id=p_business
          AND kind='whatsapp_contact' AND normalized_value=i.contact_id::text AND lead_id=i.lead_id;
        -- Remove the old phone assertion when the agency has explicitly
        -- chosen a different client for this contact.
        DELETE FROM public.client_identities ci USING public.contacts c
          WHERE ci.business_id=p_business AND c.business_id=ci.business_id AND c.id=i.contact_id
            AND ci.kind='phone' AND ci.lead_id=i.lead_id AND ci.normalized_value=public.crm_phone_key('+' || c.phone_number);
        UPDATE public.crm_inquiries SET lead_id=p_lead WHERE business_id=p_business AND contact_id=i.contact_id AND lead_id=i.lead_id;
        UPDATE public.appointments SET lead_id=p_lead WHERE business_id=p_business AND crm_contact_id=i.contact_id AND lead_id=i.lead_id;
      ELSIF i.source='website' THEN
        UPDATE public.chat_logs SET lead_id=p_lead WHERE business_id=p_business AND public_session_id=i.session_id AND lead_id=i.lead_id;
        UPDATE public.appointments SET lead_id=p_lead WHERE business_id=p_business AND crm_website_session_id=i.session_id AND lead_id=i.lead_id;
        UPDATE public.crm_inquiries SET lead_id=p_lead WHERE id=i.id;
      ELSIF i.source='website_voice' THEN
        UPDATE public.crm_inquiries SET lead_id=p_lead WHERE id=i.id;
        -- The optional voice migration adds the session and viewing links.
        IF to_regclass('public.native_voice_sessions') IS NOT NULL AND i.session_id IS NOT NULL THEN
          EXECUTE 'UPDATE public.appointments a SET lead_id=$1 FROM public.native_voice_sessions s
            WHERE s.id=$2 AND s.business_id=$3 AND a.business_id=$3 AND a.id=s.appointment_id AND a.lead_id=$4'
            USING p_lead,i.session_id,p_business,i.lead_id;
        END IF;
      ELSE
        UPDATE public.crm_inquiries SET lead_id=p_lead WHERE id=i.id;
      END IF;
    END IF;
    INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind)
      VALUES (p_business,p_lead,p_actor,'review:' || r.id,'history_linked');
  END IF;
  UPDATE public.crm_identity_reviews SET status=CASE WHEN p_lead IS NULL THEN 'dismissed' ELSE 'linked' END,
    resolved_by=p_actor,resolved_at=now() WHERE id=r.id;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.crm_save_client_profile(uuid,uuid,boolean,uuid,uuid,integer,jsonb,jsonb),
  public.crm_assign_client(uuid,uuid,uuid,uuid), public.crm_assign_chat(uuid,uuid,uuid,text,uuid,uuid,text),
  public.crm_review_identity(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_save_client_profile(uuid,uuid,boolean,uuid,uuid,integer,jsonb,jsonb),
  public.crm_assign_client(uuid,uuid,uuid,uuid), public.crm_assign_chat(uuid,uuid,uuid,text,uuid,uuid,text),
  public.crm_review_identity(uuid,uuid,uuid,uuid) TO service_role;
GRANT DELETE ON public.client_identities TO service_role;

COMMIT;
