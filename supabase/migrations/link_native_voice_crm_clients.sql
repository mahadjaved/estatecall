BEGIN;
-- Apply only when the native voice tables and actions are installed.
DO $$
DECLARE row record; captured jsonb;
BEGIN
 FOR row IN SELECT s.id,s.business_id,s.lead_id,s.appointment_id,l.name,l.email,l.phone
   FROM public.native_voice_sessions s JOIN public.leads l ON l.id=s.lead_id AND l.business_id=s.business_id
 LOOP
  captured := public.crm_resolve_client(row.business_id,'website_voice',row.id::text,
    jsonb_strip_nulls(jsonb_build_object('name',row.name,'email',row.email,'phone',row.phone)),
    NULL,row.id,NULL,NULL,row.lead_id);
  IF row.appointment_id IS NOT NULL THEN
   UPDATE public.appointments SET lead_id=row.lead_id
     WHERE business_id=row.business_id AND id=row.appointment_id AND lead_id IS NULL;
   UPDATE public.crm_identity_reviews SET status='linked',resolved_at=now()
     WHERE business_id=row.business_id AND legacy_kind='viewing' AND legacy_id=row.appointment_id AND status='open';
  END IF;
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.apply_native_voice_action(p_session uuid, p_kind text, p_values jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.native_voice_sessions; l public.leads; saved uuid; when_at timestamptz; captured jsonb;
BEGIN
 SELECT * INTO s FROM public.native_voice_sessions WHERE id=p_session FOR UPDATE;
 IF NOT FOUND OR s.status <> 'connected' OR s.expires_at <= now() THEN RAISE EXCEPTION 'call_expired'; END IF;
 IF p_kind='save_contact' THEN
  IF coalesce(length(trim(p_values->>'name')),0)=0 OR (coalesce(p_values->>'email','')='' AND coalesce(p_values->>'phone','')='') THEN RAISE EXCEPTION 'contact_required'; END IF;
  captured := public.crm_resolve_client(s.business_id,'website_voice',s.id::text,
    p_values - 'confirmed',NULL,s.id,NULL,NULL,s.lead_id);
  UPDATE public.native_voice_sessions SET lead_id=(captured->>'lead_id')::uuid WHERE id=s.id;
  RETURN '{"success":true,"message":"Contact details saved for follow-up."}'::jsonb;
 ELSIF p_kind='request_viewing' THEN
  IF s.appointment_id IS NOT NULL THEN RETURN '{"success":true,"message":"This conversation already has a viewing request. The team will confirm availability."}'::jsonb; END IF;
  IF p_values->>'confirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'confirmation_required'; END IF;
  SELECT * INTO l FROM public.leads WHERE id=coalesce((SELECT lead_id FROM public.crm_inquiries WHERE business_id=s.business_id
    AND source='website_voice' AND external_event_id=s.id::text),s.lead_id) AND business_id=s.business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'save_contact_first'; END IF;
  when_at=(p_values->>'scheduled_at')::timestamptz;
  IF when_at IS NULL OR when_at<=now() OR when_at>now()+interval '366 days' THEN RAISE EXCEPTION 'invalid_date'; END IF;
  INSERT INTO public.appointments (business_id,lead_id,lead_name,lead_email,lead_phone,scheduled_at,status,notes)
  VALUES(s.business_id,l.id,l.name,l.email,l.phone,when_at,'scheduled','Website voice viewing request; team must confirm availability. '||coalesce(p_values->>'notes','')) RETURNING id INTO saved;
  UPDATE public.native_voice_sessions SET appointment_id=saved WHERE id=s.id;
  RETURN '{"success":true,"message":"Viewing request saved. The team must confirm availability; do not describe the appointment as confirmed."}'::jsonb;
 END IF;
 RAISE EXCEPTION 'unknown_action';
END $$;
REVOKE ALL ON FUNCTION public.apply_native_voice_action(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_native_voice_action(uuid,text,jsonb) TO service_role;
COMMIT;
