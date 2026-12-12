BEGIN;

CREATE OR REPLACE FUNCTION public.crm_booking_lock(p_business uuid)
RETURNS void LANGUAGE sql SET search_path='' AS $$
  INSERT INTO public.crm_booking_locks (business_id, stamp) VALUES (p_business, clock_timestamp())
  ON CONFLICT (business_id) DO UPDATE SET stamp=excluded.stamp;
$$;

CREATE OR REPLACE FUNCTION public.crm_booking_check_time(
  p_business uuid, p_start timestamptz, p_zone text, p_duration integer
) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE local_start timestamp; local_end timestamp; settings public.crm_booking_settings;
BEGIN
  IF p_zone IS NULL OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_zone)
    OR p_start IS NULL OR NOT isfinite(p_start) OR p_start <= now() OR p_start > now()+interval '366 days'
    OR p_duration IS NULL OR p_duration NOT IN (15,30,45,60,90,120) THEN
    RAISE EXCEPTION 'invalid_time' USING ERRCODE='22023';
  END IF;
  local_start := p_start AT TIME ZONE p_zone;
  IF extract(minute FROM local_start)::int % 15 <> 0 OR extract(second FROM local_start) <> 0 THEN
    RAISE EXCEPTION 'invalid_interval' USING ERRCODE='22023';
  END IF;
  SELECT * INTO settings FROM public.crm_booking_settings WHERE business_id=p_business;
  IF FOUND THEN
    local_start := p_start AT TIME ZONE settings.timezone;
    local_end := (p_start+make_interval(mins=>p_duration)) AT TIME ZONE settings.timezone;
    IF local_start::time < settings.opens_at OR local_end > local_start::date + settings.closes_at
      OR local_end <= local_start THEN
      RAISE EXCEPTION 'outside_working_hours' USING ERRCODE='22023';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.crm_booking_has_conflict(
  p_business uuid, p_id uuid, p_person uuid, p_listing uuid, p_start timestamptz, p_end timestamptz
) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.business_id=p_business AND a.id IS DISTINCT FROM p_id
      AND a.status IN ('scheduled','confirmed') AND a.scheduled_at<p_end
      AND coalesce(a.ends_at,a.scheduled_at+interval '45 minutes')>p_start
      AND (a.assigned_to IS NULL OR p_person IS NULL OR a.assigned_to=p_person
        OR (p_listing IS NOT NULL AND a.listing_id=p_listing AND EXISTS (
          SELECT 1 FROM public.crm_booking_settings s WHERE s.business_id=p_business AND s.exclusive_listings)))
  );
$$;

CREATE OR REPLACE FUNCTION public.crm_booking_reservation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.scheduled_at IS NOT DISTINCT FROM OLD.scheduled_at
    AND NEW.duration_minutes=OLD.duration_minutes AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to
    AND NEW.listing_id IS NOT DISTINCT FROM OLD.listing_id
    AND NEW.business_id=OLD.business_id
    AND (NEW.status IN ('scheduled','confirmed'))=(OLD.status IN ('scheduled','confirmed')) THEN
    RETURN NEW;
  END IF;

  NEW.ends_at := NEW.scheduled_at+make_interval(mins=>NEW.duration_minutes);
  IF NEW.status IN ('scheduled','confirmed') THEN
    PERFORM public.crm_booking_lock(NEW.business_id);
    IF public.crm_booking_has_conflict(NEW.business_id,NEW.id,NEW.assigned_to,NEW.listing_id,NEW.scheduled_at,NEW.ends_at) THEN
      RAISE EXCEPTION 'slot_taken' USING ERRCODE='23P01';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS zz_crm_booking_reservation_guard ON public.appointments;
-- On legacy inserts, crm_link_viewing takes the identity lock first.
CREATE TRIGGER zz_crm_booking_reservation_guard BEFORE INSERT OR UPDATE OF business_id,scheduled_at,
  duration_minutes,assigned_to,listing_id,status ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.crm_booking_reservation_guard();

CREATE OR REPLACE FUNCTION public.crm_booking_mutate(
  p_business uuid, p_actor uuid, p_source text, p_request text, p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  a public.appointments; r public.reschedule_requests; c public.crm_booking_commands; l public.leads;
  contact public.contacts; token public.crm_booking_portal_tokens; workspace_owner uuid;
  command text := p_values->>'command'; scope_key text; booking_id uuid := (p_values->>'id')::uuid;
  booking_contact uuid := (p_values->>'contactId')::uuid; booking_client uuid := (p_values->>'clientId')::uuid;
  listing uuid := (p_values->>'listingId')::uuid; person uuid := (p_values->>'assigneeId')::uuid;
  start_at timestamptz := (p_values->>'scheduledAt')::timestamptz;
  zone text := p_values->>'timezone'; duration integer := (p_values->>'durationMinutes')::integer;
  kind text := coalesce(p_values->>'kind','showing'); next_status text;
  opportunity uuid := (p_values->>'opportunityId')::uuid;
  session_id uuid := (p_values->>'sessionId')::uuid; captured jsonb;
  replay boolean := false; is_reservation boolean := false; out_payload jsonb; confirmation text;
BEGIN
  IF p_request IS NULL OR length(p_request) NOT BETWEEN 8 AND 180 OR command IS NULL OR p_source IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE='22023';
  END IF;
  SELECT b.user_id INTO workspace_owner FROM public.businesses b WHERE b.id=p_business;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE='P0002'; END IF;

  IF p_source='portal' THEN
    SELECT * INTO token FROM public.crm_booking_portal_tokens
      WHERE token_hash=p_values->>'tokenHash' AND appointment_id=booking_id
        AND revoked_at IS NULL AND expires_at>now() FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE='P0002'; END IF;
    IF command NOT IN ('cancel','request_reschedule','confirm') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  ELSIF p_source IN ('schedule','viewings','whatsapp_agent') THEN
    IF p_actor IS DISTINCT FROM workspace_owner AND NOT EXISTS (
      SELECT 1 FROM public.business_members m WHERE m.business_id=p_business AND m.user_id=p_actor
        AND m.is_active AND m.role::text <> 'viewer'
        AND (CASE p_source WHEN 'whatsapp_agent' THEN m.permissions->>'whatsapp'='full'
             ELSE m.permissions->>'schedule'='full' OR m.permissions->>'viewings'='full' END)) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
    END IF;
    IF p_source='whatsapp_agent' AND command <> 'create' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  ELSIF p_source NOT IN ('website','widget','whatsapp','website_voice') OR command <> 'create' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;

  -- Use the Phase 3 identity lock before taking booking and row locks.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-identity:'||p_business::text,0));
  IF booking_contact IS NOT NULL THEN
    SELECT * INTO contact FROM public.contacts WHERE business_id=p_business AND contacts.id=booking_contact FOR SHARE;
    IF NOT FOUND OR (p_source='whatsapp_agent' AND p_actor IS DISTINCT FROM workspace_owner
      AND contact.assigned_to IS DISTINCT FROM p_actor) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE='P0002';
    END IF;
    booking_client := contact.lead_id;
  ELSIF p_source IN ('whatsapp','whatsapp_agent') THEN
    RAISE EXCEPTION 'contact_required' USING ERRCODE='22023';
  END IF;

  scope_key := p_source || ':' || coalesce(p_actor::text,booking_contact::text,token.appointment_id::text,'public');
  PERFORM public.crm_booking_lock(p_business);
  SELECT * INTO c FROM public.crm_booking_commands WHERE business_id=p_business AND scope=scope_key AND request_id=p_request;
  IF FOUND THEN
    IF c.payload IS DISTINCT FROM (p_values-'tokenHash') THEN RAISE EXCEPTION 'request_mismatch' USING ERRCODE='23505'; END IF;
    booking_id := c.appointment_id;
    replay := true;
  END IF;

  IF command <> 'create' OR replay THEN
    SELECT * INTO a FROM public.appointments x WHERE x.business_id=p_business AND x.id=booking_id FOR UPDATE;
    IF NOT FOUND OR (p_actor IS NOT NULL AND p_actor<>workspace_owner AND a.assigned_to IS DISTINCT FROM p_actor
          AND a.created_by IS DISTINCT FROM p_actor) THEN
      RAISE EXCEPTION 'not_found' USING ERRCODE='P0002';
    END IF;
  END IF;
  IF replay THEN
    SELECT state INTO confirmation FROM public.crm_booking_outbox o WHERE o.appointment_id=a.id
      AND o.channel<>'internal' ORDER BY o.appointment_version DESC LIMIT 1;
    RETURN jsonb_build_object('appointment',to_jsonb(a),'replayed',true,'confirmation',confirmation);
  END IF;
  IF command <> 'create' AND a.booking_version IS DISTINCT FROM (p_values->>'version')::integer THEN
    RAISE EXCEPTION 'stale_version' USING ERRCODE='23505';
  END IF;

  IF p_source='whatsapp' THEN
    -- The matching draft survives a retried confirmation, and replacement
    -- cannot race past this row lock while the booking is being saved.
    PERFORM 1 FROM public.whatsapp_appointment_drafts d WHERE business_id=p_business AND d.contact_id=booking_contact
      AND d.data->>'bookingToken'=p_request AND d.created_at>now()-interval '30 minutes' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'stale_draft' USING ERRCODE='23505'; END IF;
  END IF;

  IF command='create' THEN
    IF booking_client IS NOT NULL THEN
      SELECT * INTO l FROM public.leads x WHERE x.business_id=p_business AND x.id=booking_client;
      IF NOT FOUND OR (booking_contact IS NULL AND p_actor IS NOT NULL AND p_actor<>workspace_owner
        AND l.created_by IS DISTINCT FROM p_actor AND l.assigned_to IS DISTINCT FROM p_actor) THEN
        RAISE EXCEPTION 'not_found' USING ERRCODE='P0002';
      END IF;
    END IF;
    IF listing IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.listings x WHERE x.business_id=p_business AND x.id=listing
        AND (p_source IN ('website','widget','website_voice','whatsapp') AND x.is_active AND x.status='available'
          OR p_actor=workspace_owner OR x.created_by=p_actor OR x.assigned_to=p_actor)
    ) THEN RAISE EXCEPTION 'not_found' USING ERRCODE='P0002'; END IF;
    IF opportunity IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.crm_opportunities o WHERE o.business_id=p_business AND o.id=opportunity
        AND o.lead_id=booking_client AND (p_actor=workspace_owner OR o.owner_id=p_actor)
        AND (kind='showing' OR o.intent=split_part(kind,'_',1))
    ) THEN RAISE EXCEPTION 'not_found' USING ERRCODE='P0002'; END IF;
    IF kind NOT IN ('showing','buyer_consultation','seller_consultation') OR
      coalesce(nullif(trim(p_values->>'name'),''),l.name) IS NULL THEN
      RAISE EXCEPTION 'invalid_viewing' USING ERRCODE='22023';
    END IF;
    next_status := CASE WHEN p_source='website_voice' THEN 'pending' ELSE 'scheduled' END;
    person := coalesce(person,p_actor,contact.assigned_to,workspace_owner);
    -- A channel may still route to an inactive former agent. Use the owner.
    IF (p_actor IS NULL OR p_source='whatsapp_agent') AND person IS DISTINCT FROM workspace_owner AND NOT EXISTS (
      SELECT 1 FROM public.business_members m WHERE m.business_id=p_business AND m.user_id=person
        AND m.is_active AND m.role::text <> 'viewer'
        AND (m.permissions->>'schedule'='full' OR m.permissions->>'viewings'='full')) THEN person:=workspace_owner; END IF;
  ELSE
    next_status := a.status;
    person := a.assigned_to;
    duration := coalesce(duration,a.duration_minutes);
    zone := coalesce(zone,a.timezone,'UTC');
    listing := a.listing_id;
    IF command IN ('approve_reschedule','deny_reschedule') THEN
      SELECT * INTO r FROM public.reschedule_requests x WHERE x.business_id=p_business AND x.appointment_id=a.id
        AND x.id=(p_values->>'rescheduleId')::uuid AND x.status='pending' FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE='P0002'; END IF;
      IF command='approve_reschedule' AND r.appointment_version IS NOT NULL AND r.appointment_version<>a.booking_version THEN
        RAISE EXCEPTION 'stale_version' USING ERRCODE='23505';
      END IF;
      start_at := r.new_scheduled_at;
      zone := coalesce(r.timezone,zone);
    END IF;
    CASE command
      WHEN 'approve' THEN
        IF a.status<>'pending' THEN RAISE EXCEPTION 'invalid_transition' USING ERRCODE='22000'; END IF;
        next_status := 'scheduled';
        start_at := coalesce(start_at,a.scheduled_at);
      WHEN 'confirm' THEN
        IF a.status<>'scheduled' THEN RAISE EXCEPTION 'invalid_transition' USING ERRCODE='22000'; END IF;
        next_status := 'confirmed';
      WHEN 'cancel' THEN
        IF a.status NOT IN ('pending','scheduled','confirmed') THEN RAISE EXCEPTION 'invalid_transition' USING ERRCODE='22000'; END IF;
        next_status := 'cancelled';
      WHEN 'complete','no_show' THEN
        IF a.status NOT IN ('scheduled','confirmed') THEN RAISE EXCEPTION 'invalid_transition' USING ERRCODE='22000'; END IF;
        next_status := CASE command WHEN 'complete' THEN 'completed' ELSE 'no_show' END;
      WHEN 'reschedule','request_reschedule','approve_reschedule' THEN
        IF a.status NOT IN ('scheduled','confirmed') THEN RAISE EXCEPTION 'invalid_transition' USING ERRCODE='22000'; END IF;
        IF command<>'request_reschedule' THEN next_status := 'scheduled'; END IF;
      WHEN 'assign' THEN
        IF p_actor IS DISTINCT FROM workspace_owner THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
        person := (p_values->>'assigneeId')::uuid;
      WHEN 'edit','deny_reschedule' THEN NULL;
      ELSE RAISE EXCEPTION 'invalid_transition' USING ERRCODE='22000';
    END CASE;
  END IF;

  is_reservation := command IN ('create','approve','reschedule','approve_reschedule');
  IF is_reservation OR command='request_reschedule' THEN
    duration := coalesce(duration,45);
    zone := coalesce(zone,'UTC');
    PERFORM public.crm_booking_check_time(p_business,start_at,zone,duration);
  END IF;
  IF is_reservation AND next_status='scheduled' THEN person := coalesce(person,workspace_owner); END IF;
  IF (is_reservation OR command='assign') AND person IS NOT NULL AND person IS DISTINCT FROM workspace_owner AND NOT EXISTS (
    SELECT 1 FROM public.business_members m WHERE m.business_id=p_business AND m.user_id=person
      AND m.is_active AND m.role::text <> 'viewer'
      AND (m.permissions->>'schedule'='full' OR m.permissions->>'viewings'='full')
  ) THEN RAISE EXCEPTION 'invalid_assignee' USING ERRCODE='22023'; END IF;
  IF command='create' AND p_actor IS NOT NULL AND p_actor<>workspace_owner AND person<>p_actor
    AND NOT (p_source='whatsapp_agent' AND person=workspace_owner) THEN
    RAISE EXCEPTION 'invalid_assignee' USING ERRCODE='22023';
  END IF;

  IF command='create' THEN
    IF booking_client IS NULL THEN
      captured := public.crm_resolve_client(
        p_business, CASE WHEN booking_contact IS NOT NULL THEN 'whatsapp'
          WHEN p_source IN ('website','widget') THEN 'website' ELSE 'manual' END,
        coalesce(session_id::text,'booking:'||scope_key||':'||p_request),
        jsonb_build_object('name',p_values->>'name','email',p_values->>'email','phone',p_values->>'phone'),
        booking_contact,session_id,listing,p_actor
      );
      booking_client := (captured->>'lead_id')::uuid;
    END IF;
    INSERT INTO public.appointments (business_id,created_by,assigned_to,lead_id,crm_contact_id,crm_website_session_id,
      listing_id,booking_opportunity_id,lead_name,lead_email,lead_phone,scheduled_at,timezone,duration_minutes,booking_source,booking_kind,status,notes)
    VALUES (p_business,p_actor,person,booking_client,booking_contact,session_id,listing,opportunity,
      coalesce(nullif(trim(p_values->>'name'),''),l.name),coalesce(p_values->>'email',l.email),
      coalesce(p_values->>'phone',l.phone),start_at,zone,duration,p_source,kind,next_status,p_values->>'notes')
    RETURNING * INTO a;
  ELSE
    UPDATE public.appointments x SET booking_version=x.booking_version+1,status=next_status,
      scheduled_at=CASE WHEN is_reservation THEN start_at ELSE x.scheduled_at END,
      duration_minutes=CASE WHEN is_reservation THEN duration ELSE x.duration_minutes END,
      timezone=CASE WHEN is_reservation THEN zone ELSE x.timezone END,
      assigned_to=person,
      lead_name=CASE WHEN p_actor IS NOT NULL THEN coalesce(nullif(trim(p_values->>'name'),''),x.lead_name) ELSE x.lead_name END,
      lead_email=CASE WHEN p_actor IS NOT NULL AND p_values?'email' THEN p_values->>'email' ELSE x.lead_email END,
      lead_phone=CASE WHEN p_actor IS NOT NULL AND p_values?'phone' THEN p_values->>'phone' ELSE x.lead_phone END,
      notes=CASE WHEN p_actor IS NOT NULL AND p_values?'notes' THEN p_values->>'notes' ELSE x.notes END,
      booking_outcome=CASE WHEN command IN ('complete','no_show') THEN p_values->>'outcome' ELSE x.booking_outcome END
    WHERE x.id=a.id RETURNING * INTO a;
  END IF;

  IF command='request_reschedule' THEN
    UPDATE public.reschedule_requests SET status='denied' WHERE appointment_id=a.id AND status='pending';
    INSERT INTO public.reschedule_requests (appointment_id,business_id,client_email,client_name,
      new_scheduled_at,appointment_version,timezone)
    VALUES (a.id,p_business,coalesce(a.lead_email,''),a.lead_name,start_at,a.booking_version,zone);
  ELSIF command IN ('approve_reschedule','deny_reschedule') THEN
    UPDATE public.reschedule_requests SET status=CASE command WHEN 'approve_reschedule' THEN 'approved' ELSE 'denied' END
      WHERE reschedule_requests.id=r.id;
  ELSIF command IN ('cancel','complete','no_show','reschedule') THEN
    UPDATE public.reschedule_requests SET status='denied' WHERE appointment_id=a.id AND status='pending';
  END IF;

  INSERT INTO public.crm_booking_commands (business_id,scope,request_id,payload,appointment_id)
    VALUES (p_business,scope_key,p_request,p_values-'tokenHash',a.id);
  INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind,detail)
    VALUES (p_business,a.lead_id,p_actor,'booking:'||a.id||':'||a.booking_version,'booking_'||command,a.id::text);
  out_payload := jsonb_build_object('name',a.lead_name,'email',a.lead_email,'contactId',a.crm_contact_id,
    'scheduledAt',a.scheduled_at,'timezone',a.timezone,'status',a.status,'replyTo',p_values->>'replyTo');
  IF command NOT IN ('edit','assign') THEN
    INSERT INTO public.crm_booking_outbox (appointment_id,business_id,appointment_version,channel,event,payload)
      VALUES (a.id,p_business,a.booking_version,'internal',command,out_payload);
  END IF;
  IF is_reservation AND next_status='scheduled' AND (a.lead_email IS NOT NULL OR a.crm_contact_id IS NOT NULL) THEN
    INSERT INTO public.crm_booking_outbox (appointment_id,business_id,appointment_version,channel,event,payload)
      VALUES (a.id,p_business,a.booking_version,CASE WHEN a.crm_contact_id IS NULL THEN 'email' ELSE 'whatsapp' END,
              command,out_payload);
  END IF;
  SELECT state INTO confirmation FROM public.crm_booking_outbox o WHERE o.appointment_id=a.id
    AND o.channel<>'internal' ORDER BY o.appointment_version DESC LIMIT 1;
  RETURN jsonb_build_object('appointment',to_jsonb(a),'replayed',false,'confirmation',confirmation);
END;
$$;

-- The existing WhatsApp receipt table preserves the strongest status even
-- when a webhook precedes the provider response or arrives out of order.
CREATE OR REPLACE FUNCTION public.crm_booking_reconcile_whatsapp(p_business uuid, p_provider_id text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  UPDATE public.crm_booking_outbox o SET state=CASE r.status WHEN 'failed' THEN 'failed' ELSE 'accepted' END
  FROM public.whatsapp_delivery_receipts r
  WHERE r.business_id=p_business AND r.wa_message_id=p_provider_id
    AND o.business_id=r.business_id AND o.provider_id=r.wa_message_id AND o.channel='whatsapp';
$$;

CREATE OR REPLACE FUNCTION public.crm_booking_on_whatsapp_receipt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.crm_booking_reconcile_whatsapp(NEW.business_id,NEW.wa_message_id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_booking_whatsapp_receipt ON public.whatsapp_delivery_receipts;
CREATE TRIGGER crm_booking_whatsapp_receipt AFTER INSERT OR UPDATE ON public.whatsapp_delivery_receipts
  FOR EACH ROW EXECUTE FUNCTION public.crm_booking_on_whatsapp_receipt();

REVOKE ALL ON FUNCTION public.crm_booking_reconcile_whatsapp(uuid,text), public.crm_booking_on_whatsapp_receipt()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_booking_reconcile_whatsapp(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.crm_booking_lock(uuid), public.crm_booking_check_time(uuid,timestamptz,text,integer),
  public.crm_booking_has_conflict(uuid,uuid,uuid,uuid,timestamptz,timestamptz), public.crm_booking_reservation_guard(),
  public.crm_booking_mutate(uuid,uuid,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_booking_mutate(uuid,uuid,text,text,jsonb),
  public.crm_booking_check_time(uuid,timestamptz,text,integer),
  public.crm_booking_has_conflict(uuid,uuid,uuid,uuid,timestamptz,timestamptz) TO service_role;

CREATE OR REPLACE VIEW public.crm_booking_legacy_review AS
SELECT a.business_id,a.id,a.scheduled_at,a.assigned_to,
  (a.assigned_to IS NULL OR (a.assigned_to<>b_owner.user_id AND NOT EXISTS (
    SELECT 1 FROM public.business_members m WHERE m.business_id=a.business_id AND m.user_id=a.assigned_to
      AND m.is_active AND m.role::text<>'viewer'
      AND (m.permissions->>'schedule'='full' OR m.permissions->>'viewings'='full')
  ))) AS missing_owner,
  EXISTS (SELECT 1 FROM public.appointments b WHERE a.business_id=b.business_id AND a.id<>b.id
    AND b.status IN ('scheduled','confirmed') AND b.scheduled_at<a.ends_at AND b.ends_at>a.scheduled_at
    AND (a.assigned_to IS NULL OR b.assigned_to IS NULL OR a.assigned_to=b.assigned_to)) AS has_overlap
FROM public.appointments a JOIN public.businesses b_owner ON b_owner.id=a.business_id
WHERE a.scheduled_at>=now() AND a.booking_source IS NULL AND a.status IN ('scheduled','confirmed');
REVOKE ALL ON public.crm_booking_legacy_review FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crm_booking_legacy_review TO service_role;

COMMIT;
