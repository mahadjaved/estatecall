CREATE TABLE IF NOT EXISTS public.whatsapp_message_reactions (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  target_wa_message_id text NOT NULL,
  actor text NOT NULL CHECK (actor IN ('customer', 'business')),
  emoji text NOT NULL,
  event_at timestamptz NOT NULL,
  event_id text NOT NULL,
  PRIMARY KEY (business_id, contact_id, target_wa_message_id, actor)
);

ALTER TABLE public.whatsapp_message_reactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_message_reactions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_message_reactions TO service_role;

CREATE OR REPLACE FUNCTION public.record_whatsapp_reaction(
  p_business_id uuid, p_contact_id uuid, p_target text, p_actor text,
  p_emoji text, p_event_at timestamptz, p_event_id text
) RETURNS void LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO public.whatsapp_message_reactions AS reactions
    (business_id, contact_id, target_wa_message_id, actor, emoji, event_at, event_id)
  VALUES (p_business_id, p_contact_id, p_target, p_actor, p_emoji, p_event_at, p_event_id)
  ON CONFLICT (business_id, contact_id, target_wa_message_id, actor) DO UPDATE
    SET emoji = EXCLUDED.emoji, event_at = EXCLUDED.event_at, event_id = EXCLUDED.event_id
    WHERE (reactions.event_at, reactions.event_id) < (EXCLUDED.event_at, EXCLUDED.event_id);
$$;

REVOKE ALL ON FUNCTION public.record_whatsapp_reaction(uuid, uuid, text, text, text, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_whatsapp_reaction(uuid, uuid, text, text, text, timestamptz, text) TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_delete_message_reactions()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  DELETE FROM public.whatsapp_message_reactions
    WHERE business_id = OLD.business_id AND contact_id = OLD.contact_id
      AND target_wa_message_id = OLD.wa_message_id;
  RETURN OLD;
END
$$;

DROP TRIGGER IF EXISTS whatsapp_delete_message_reactions ON public.messages;
CREATE TRIGGER whatsapp_delete_message_reactions
  AFTER DELETE ON public.messages
  FOR EACH ROW WHEN (OLD.wa_message_id IS NOT NULL)
  EXECUTE FUNCTION public.whatsapp_delete_message_reactions();
