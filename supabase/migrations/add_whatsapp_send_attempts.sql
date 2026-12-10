CREATE TABLE IF NOT EXISTS public.whatsapp_send_attempts (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  http_status integer,
  message_ids uuid[] NOT NULL DEFAULT '{}',
  error text,
  error_code integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, request_id)
);

ALTER TABLE public.whatsapp_send_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_send_attempts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.whatsapp_send_attempts TO service_role;
