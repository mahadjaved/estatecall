-- Fix: Meta webhook verification fails with 403 due to RLS blocking unauthenticated SELECT on whatsapp_config
-- Run this migration against your Supabase project

-- 1. Add public SELECT policy so Meta's verification request can query verify_token
DROP POLICY IF EXISTS "Public read whatsapp_config for verification" ON public.whatsapp_config;
CREATE POLICY "Public read whatsapp_config for verification"
  ON public.whatsapp_config FOR SELECT USING (true);

-- 2. Ensure a default whatsapp_config row exists for each business with the default verify token
--    This only inserts if no config exists for the business yet
INSERT INTO public.whatsapp_config (business_id, verify_token, is_active, auto_reply)
SELECT id, 'estatecall_verify', false, true
FROM public.businesses b
WHERE NOT EXISTS (
  SELECT 1 FROM public.whatsapp_config c WHERE c.business_id = b.id
);
