BEGIN;

CREATE TABLE public.crm_working_drafts (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object' AND octet_length(payload::text)<=24000),
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id,user_id,contact_id),
  FOREIGN KEY (business_id,contact_id) REFERENCES public.contacts(business_id,id) ON DELETE CASCADE
);
ALTER TABLE public.crm_working_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_working_drafts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.crm_working_drafts TO service_role;

CREATE FUNCTION public.crm_whatsapp_draft_access(p_business uuid,p_user uuid,p_contact uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS (SELECT 1 FROM public.contacts c CROSS JOIN public.crm_flow_permissions(p_business,p_user) a
     WHERE c.business_id=p_business AND c.id=p_contact
       AND (a.is_owner OR (a.grants->>'whatsapp'='full' AND c.assigned_to=p_user)))
$$;

CREATE FUNCTION public.crm_save_working_draft(p_business uuid,p_user uuid,p_contact uuid,p_version integer,p_payload jsonb)
RETURNS integer LANGUAGE plpgsql SET search_path='' AS $$
DECLARE revision integer; previous public.crm_working_drafts;
BEGIN
  PERFORM 1 FROM public.contacts WHERE business_id=p_business AND id=p_contact FOR SHARE;
  IF NOT public.crm_whatsapp_draft_access(p_business,p_user,p_contact) THEN
    RAISE EXCEPTION 'contact_unavailable' USING ERRCODE='P0002';
  END IF;
  IF p_version=0 THEN
    INSERT INTO public.crm_working_drafts(business_id,user_id,contact_id,payload)
    VALUES(p_business,p_user,p_contact,p_payload) ON CONFLICT DO NOTHING RETURNING version INTO revision;
  ELSE
    UPDATE public.crm_working_drafts SET payload=p_payload,version=version+1,updated_at=now()
      WHERE business_id=p_business AND user_id=p_user AND contact_id=p_contact AND version=p_version RETURNING version INTO revision;
  END IF;
  IF revision IS NULL THEN
    SELECT * INTO previous FROM public.crm_working_drafts WHERE business_id=p_business AND user_id=p_user AND contact_id=p_contact;
    IF previous.version=p_version+1 AND previous.payload=p_payload THEN RETURN previous.version; END IF;
    RAISE EXCEPTION 'stale_draft' USING ERRCODE='P0001';
  END IF;
  RETURN revision;
END $$;

REVOKE ALL ON FUNCTION public.crm_whatsapp_draft_access(uuid,uuid,uuid),
  public.crm_save_working_draft(uuid,uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_whatsapp_draft_access(uuid,uuid,uuid),
  public.crm_save_working_draft(uuid,uuid,uuid,integer,jsonb) TO service_role;
COMMIT;
