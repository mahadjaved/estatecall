ALTER TABLE public.contacts ALTER COLUMN phone_number DROP NOT NULL;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS wa_user_id text;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS wa_username text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_business_wa_user_id
  ON public.contacts (business_id, wa_user_id) WHERE wa_user_id IS NOT NULL;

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
      name = coalesce(p_name, name)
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
