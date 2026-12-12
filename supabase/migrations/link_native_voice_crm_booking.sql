-- Apply only after the optional Phase 3 native voice integration.
BEGIN;
CREATE OR REPLACE FUNCTION public.apply_native_voice_action(p_session uuid, p_kind text, p_values jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.native_voice_sessions; l public.leads; saved jsonb; when_at timestamptz; captured jsonb;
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
  IF s.appointment_id IS NOT NULL THEN
    RETURN jsonb_build_object('success',true,'appointmentId',s.appointment_id,
      'message','This conversation already has a viewing request. The team will confirm availability.');
  END IF;
  IF p_values->>'confirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'confirmation_required'; END IF;
  SELECT * INTO l FROM public.leads WHERE id=coalesce((SELECT lead_id FROM public.crm_inquiries WHERE business_id=s.business_id
    AND source='website_voice' AND external_event_id=s.id::text),s.lead_id) AND business_id=s.business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'save_contact_first'; END IF;
  IF (p_values->>'scheduled_at') IS NULL OR (p_values->>'scheduled_at') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
    THEN RAISE EXCEPTION 'invalid_date'; END IF;
  when_at=(p_values->>'scheduled_at')::timestamptz;
  IF when_at IS NULL OR when_at<=now() OR when_at>now()+interval '366 days' THEN RAISE EXCEPTION 'invalid_date'; END IF;
  saved := public.crm_booking_mutate(s.business_id,NULL,'website_voice',s.id::text,
    jsonb_build_object('command','create','clientId',l.id,'scheduledAt',when_at,
      'timezone',coalesce(p_values->>'timezone','UTC'),'notes',p_values->>'notes'));
  UPDATE public.native_voice_sessions SET appointment_id=(saved->'appointment'->>'id')::uuid WHERE id=s.id;
  RETURN jsonb_build_object('success',true,'appointmentId',saved->'appointment'->>'id',
    'message','Viewing request saved. The team must confirm availability; do not describe the appointment as confirmed.');
 END IF;
 RAISE EXCEPTION 'unknown_action';
END $$;
REVOKE ALL ON FUNCTION public.apply_native_voice_action(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_native_voice_action(uuid,text,jsonb) TO service_role;
COMMIT;
