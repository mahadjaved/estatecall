BEGIN;
ALTER TABLE public.native_voice_sessions ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL;
ALTER TABLE public.native_voice_sessions ADD COLUMN IF NOT EXISTS appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL;
-- One contact and one appointment per voice session; retries cannot create duplicates.
-- Never look up private customer records from a visitor's claimed email/phone.
CREATE OR REPLACE FUNCTION public.apply_native_voice_action(p_session uuid, p_kind text, p_values jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.native_voice_sessions; l public.leads; saved uuid; when_at timestamptz;
BEGIN
 SELECT * INTO s FROM public.native_voice_sessions WHERE id=p_session FOR UPDATE;
 IF NOT FOUND OR s.status <> 'connected' OR s.expires_at <= now() THEN RAISE EXCEPTION 'call_expired'; END IF;
 IF p_kind='save_contact' THEN
  IF coalesce(length(trim(p_values->>'name')),0)=0 OR (coalesce(p_values->>'email','')='' AND coalesce(p_values->>'phone','')='') THEN RAISE EXCEPTION 'contact_required'; END IF;
  IF s.lead_id IS NULL THEN
   INSERT INTO public.leads (business_id,name,email,phone,source,notes)
   VALUES(s.business_id,p_values->>'name',p_values->>'email',p_values->>'phone','website_voice',coalesce(p_values->>'notes','')) RETURNING id INTO saved;
   UPDATE public.native_voice_sessions SET lead_id=saved WHERE id=s.id;
  ELSE
   UPDATE public.leads SET name=p_values->>'name',email=p_values->>'email',phone=p_values->>'phone',notes=coalesce(p_values->>'notes','') WHERE id=s.lead_id AND business_id=s.business_id;
  END IF;
  RETURN '{"success":true,"message":"Contact details saved for follow-up."}'::jsonb;
 ELSIF p_kind='request_viewing' THEN
  IF s.appointment_id IS NOT NULL THEN RETURN '{"success":true,"message":"This conversation already has a viewing request. The team will confirm availability."}'::jsonb; END IF;
  IF p_values->>'confirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'confirmation_required'; END IF;
  SELECT * INTO l FROM public.leads WHERE id=s.lead_id AND business_id=s.business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'save_contact_first'; END IF;
  when_at=(p_values->>'scheduled_at')::timestamptz;
  IF when_at IS NULL OR when_at<=now() OR when_at>now()+interval '366 days' THEN RAISE EXCEPTION 'invalid_date'; END IF;
  INSERT INTO public.appointments (business_id,lead_name,lead_email,lead_phone,scheduled_at,status,notes)
  VALUES(s.business_id,l.name,l.email,l.phone,when_at,'scheduled','Website voice viewing request; team must confirm availability. '||coalesce(p_values->>'notes','')) RETURNING id INTO saved;
  UPDATE public.native_voice_sessions SET appointment_id=saved WHERE id=s.id;
  RETURN '{"success":true,"message":"Viewing request saved. The team must confirm availability; do not describe the appointment as confirmed."}'::jsonb;
 END IF;
 RAISE EXCEPTION 'unknown_action';
END $$;
REVOKE ALL ON FUNCTION public.apply_native_voice_action(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_native_voice_action(uuid,text,jsonb) TO service_role;
COMMIT;
