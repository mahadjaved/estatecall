CREATE TABLE IF NOT EXISTS public.whatsapp_delivery_receipts (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  wa_message_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('sent', 'failed', 'delivered', 'read')),
  error_message text,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, wa_message_id)
);

ALTER TABLE public.whatsapp_delivery_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_delivery_receipts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.whatsapp_delivery_receipts TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_delivery_rank(p_status text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_status
    WHEN 'sent' THEN 1 WHEN 'failed' THEN 2 WHEN 'delivered' THEN 3 WHEN 'read' THEN 4 ELSE 0
  END
$$;

CREATE OR REPLACE FUNCTION public.record_whatsapp_delivery_receipt(
  p_business_id uuid, p_wa_message_id text, p_status text, p_error_message text
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Serialize the callback with the corresponding outbound insert.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_business_id::text || ':' || p_wa_message_id, 0)
  );

  INSERT INTO public.whatsapp_delivery_receipts AS receipts
    (business_id, wa_message_id, status, error_message)
  VALUES (p_business_id, p_wa_message_id, p_status, p_error_message)
  ON CONFLICT (business_id, wa_message_id) DO UPDATE
    SET status = EXCLUDED.status, error_message = EXCLUDED.error_message, received_at = now()
    WHERE public.whatsapp_delivery_rank(receipts.status) < public.whatsapp_delivery_rank(EXCLUDED.status);

  UPDATE public.messages AS messages
    SET status = receipt.status, error_message = receipt.error_message
    FROM public.whatsapp_delivery_receipts AS receipt
    WHERE messages.business_id = p_business_id AND messages.wa_message_id = p_wa_message_id
      AND messages.sender <> 'user'
      AND receipt.business_id = p_business_id AND receipt.wa_message_id = p_wa_message_id
      AND public.whatsapp_delivery_rank(messages.status) < public.whatsapp_delivery_rank(receipt.status);
END
$$;

REVOKE ALL ON FUNCTION public.record_whatsapp_delivery_receipt(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_whatsapp_delivery_receipt(uuid, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_apply_early_delivery_receipt()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  receipt public.whatsapp_delivery_receipts%ROWTYPE;
BEGIN
  IF NEW.wa_message_id IS NULL OR NEW.sender = 'user' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.business_id::text || ':' || NEW.wa_message_id, 0)
  );

  SELECT * INTO receipt FROM public.whatsapp_delivery_receipts
    WHERE business_id = NEW.business_id AND wa_message_id = NEW.wa_message_id;
  IF FOUND AND public.whatsapp_delivery_rank(NEW.status) < public.whatsapp_delivery_rank(receipt.status) THEN
    NEW.status := receipt.status;
    NEW.error_message := receipt.error_message;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS whatsapp_apply_early_delivery_receipt ON public.messages;
CREATE TRIGGER whatsapp_apply_early_delivery_receipt
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.whatsapp_apply_early_delivery_receipt();
