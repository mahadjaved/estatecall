-- Fix: Missing columns that the code requires but the original migration didn't include

-- 1. whatsapp_messages: add customer_phone (used by code to track which phone sent each message)
ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS customer_phone TEXT;

-- 2. whatsapp_config: add webhook_url (displayed in dashboard settings)
ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS webhook_url TEXT;

-- 3. whatsapp_config: add updated_at trigger (auto-update on changes)
CREATE OR REPLACE FUNCTION update_whatsapp_config_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS whatsapp_config_updated_at ON public.whatsapp_config;
CREATE TRIGGER whatsapp_config_updated_at
  BEFORE UPDATE ON public.whatsapp_config
  FOR EACH ROW
  EXECUTE FUNCTION update_whatsapp_config_updated_at();
