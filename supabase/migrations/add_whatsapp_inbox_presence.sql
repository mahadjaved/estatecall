CREATE TABLE IF NOT EXISTS public.whatsapp_inbox_presence (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, user_id)
);
ALTER TABLE public.whatsapp_inbox_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_inbox_presence FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.whatsapp_inbox_presence TO service_role;
