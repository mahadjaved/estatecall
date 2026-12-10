ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS last_whatsapp_reply_at timestamptz;

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS whatsapp_waiting_since timestamptz
  GENERATED ALWAYS AS (
    CASE WHEN status <> 'closed' AND
      (last_whatsapp_reply_at IS NULL OR last_inbound_at > last_whatsapp_reply_at)
    THEN last_inbound_at END
  ) STORED;

CREATE OR REPLACE FUNCTION public.touch_contact_on_message()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.contacts
    SET last_message_at = greatest(last_message_at, NEW.timestamp),
        last_inbound_at = CASE WHEN NEW.sender = 'user'
          THEN greatest(last_inbound_at, NEW.timestamp) ELSE last_inbound_at END,
        unread_count = CASE WHEN NEW.sender = 'user' THEN unread_count + 1 ELSE 0 END
    WHERE id = NEW.contact_id AND business_id = NEW.business_id;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS messages_touch_contact ON public.messages;
CREATE TRIGGER messages_touch_contact
  AFTER INSERT ON public.messages FOR EACH ROW
  EXECUTE FUNCTION public.touch_contact_on_message();

CREATE OR REPLACE FUNCTION public.touch_whatsapp_reply()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.contacts SET last_whatsapp_reply_at = NEW.timestamp
    WHERE id = NEW.contact_id AND business_id = NEW.business_id
      AND (last_whatsapp_reply_at IS NULL OR last_whatsapp_reply_at < NEW.timestamp);
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS messages_touch_whatsapp_reply ON public.messages;
CREATE TRIGGER messages_touch_whatsapp_reply
  AFTER INSERT OR UPDATE OF status ON public.messages FOR EACH ROW
  WHEN (NEW.sender <> 'user' AND NEW.status IN ('sent', 'delivered', 'read'))
  EXECUTE FUNCTION public.touch_whatsapp_reply();

WITH replies AS (
  SELECT business_id, contact_id, max(timestamp) AS last_reply
    FROM public.messages
    WHERE sender <> 'user' AND status IN ('sent', 'delivered', 'read')
    GROUP BY business_id, contact_id
)
UPDATE public.contacts AS c
  SET last_whatsapp_reply_at = greatest(c.last_whatsapp_reply_at, replies.last_reply)
  FROM replies
  WHERE replies.business_id = c.business_id AND replies.contact_id = c.id;

CREATE INDEX IF NOT EXISTS idx_contacts_whatsapp_waiting_since
  ON public.contacts (business_id, whatsapp_waiting_since)
  WHERE whatsapp_waiting_since IS NOT NULL;
