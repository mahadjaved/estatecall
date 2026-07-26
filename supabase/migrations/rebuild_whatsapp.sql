-- =====================================================================
-- WhatsApp integration — full rebuild
-- =====================================================================
-- Idempotent: safe to run on a fresh project or over the previous schema.
--
-- Tables:
--   whatsapp_config  one row per business, holds Meta Cloud API credentials
--   contacts         one row per (business, WhatsApp phone number)
--   messages         full transcript, inbound + outbound
--
-- The legacy `whatsapp_conversations` / `whatsapp_messages` tables are no
-- longer used by the app; they are left in place (if present) so no data is
-- lost, but nothing reads or writes them anymore.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. whatsapp_config
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id)
);

ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS phone_number_id      TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS waba_id              TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS access_token         TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS app_secret           TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS verify_token         TEXT NOT NULL DEFAULT 'estatecall_verify';
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS display_phone_number TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS verified_name        TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS webhook_url          TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS is_active            BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS auto_reply           BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS connection_status    TEXT NOT NULL DEFAULT 'disconnected';
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS last_error           TEXT;
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS last_verified_at     TIMESTAMPTZ;

-- Legacy columns from the first version of the schema. They only exist on
-- databases that ran add_whatsapp_integration.sql, so every reference has to be
-- guarded: on a fresh project the CREATE TABLE above never creates them.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'whatsapp_config'
       AND column_name = 'phone_number'
  ) THEN
    EXECUTE 'ALTER TABLE public.whatsapp_config ALTER COLUMN phone_number DROP NOT NULL';
  END IF;
END $$;

DO $$ BEGIN
  ALTER TABLE public.whatsapp_config
    ADD CONSTRAINT whatsapp_config_connection_status_check
    CHECK (connection_status IN ('disconnected', 'connected', 'error'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- The webhook routes inbound messages by phone_number_id, so it must be unique.
-- Older installs could have the same id on two businesses, which would make the
-- unique index below fail. Keep the most recently updated row and clear the rest.
UPDATE public.whatsapp_config c
   SET phone_number_id = NULL
 WHERE phone_number_id IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM public.whatsapp_config o
      WHERE o.phone_number_id = c.phone_number_id
        AND o.id <> c.id
        AND (o.updated_at, o.id) > (c.updated_at, c.id)
   );

CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_config_phone_number_id
  ON public.whatsapp_config (phone_number_id)
  WHERE phone_number_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wa_config_business ON public.whatsapp_config (business_id);

-- ---------------------------------------------------------------------
-- 2. contacts
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  phone_number TEXT NOT NULL,
  name TEXT,
  bot_status TEXT NOT NULL DEFAULT 'active' CHECK (bot_status IN ('active', 'paused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, phone_number)
);

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS unread_count    INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS last_inbound_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_contacts_business  ON public.contacts (business_id);
CREATE INDEX IF NOT EXISTS idx_contacts_recent    ON public.contacts (business_id, last_message_at DESC);

-- ---------------------------------------------------------------------
-- 3. messages
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('user', 'bot', 'agent')),
  content TEXT NOT NULL DEFAULT '',
  wa_message_id TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS message_type  TEXT NOT NULL DEFAULT 'text';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS media_url     TEXT;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS error_message TEXT;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS status        TEXT NOT NULL DEFAULT 'sent';

-- Widen the status domain: the Cloud API also reports pending/failed.
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_status_check;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_status_check
  CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'failed'));

ALTER TABLE public.messages ALTER COLUMN content SET DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_messages_contact   ON public.messages (contact_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_messages_business  ON public.messages (business_id, timestamp DESC);

-- Idempotency: Meta retries webhook deliveries, and every outbound send has a
-- unique wamid. This index makes duplicate inserts fail instead of duplicating.
-- Existing transcripts may already contain duplicated wamids (the previous
-- implementation had no idempotency guard). Collapse them to the earliest row
-- so the unique index can be created.
DELETE FROM public.messages m
 WHERE m.wa_message_id IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM public.messages k
      WHERE k.wa_message_id = m.wa_message_id
        AND (k.timestamp, k.id) < (m.timestamp, m.id)
   );

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_wa_message_id
  ON public.messages (wa_message_id)
  WHERE wa_message_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 4. Triggers
-- ---------------------------------------------------------------------

-- Keep whatsapp_config.updated_at fresh.
CREATE OR REPLACE FUNCTION public.touch_whatsapp_config_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS whatsapp_config_touch_updated_at ON public.whatsapp_config;
CREATE TRIGGER whatsapp_config_touch_updated_at
  BEFORE UPDATE ON public.whatsapp_config
  FOR EACH ROW EXECUTE FUNCTION public.touch_whatsapp_config_updated_at();

-- Maintain conversation ordering + unread badge from message inserts, so the
-- app never has to run a second write per message.
CREATE OR REPLACE FUNCTION public.touch_contact_on_message()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE public.contacts
     SET last_message_at = NEW.timestamp,
         last_inbound_at = CASE WHEN NEW.sender = 'user' THEN NEW.timestamp ELSE last_inbound_at END,
         unread_count    = CASE WHEN NEW.sender = 'user' THEN unread_count + 1 ELSE 0 END
   WHERE id = NEW.contact_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS messages_touch_contact ON public.messages;
CREATE TRIGGER messages_touch_contact
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_contact_on_message();

-- ---------------------------------------------------------------------
-- 5. Row level security
-- ---------------------------------------------------------------------
-- The webhook and all API routes use the service role key, which bypasses RLS.
-- Policies below therefore only need to cover the owner reading their own data
-- from the browser (realtime subscriptions).

ALTER TABLE public.whatsapp_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages        ENABLE ROW LEVEL SECURITY;

-- Remove the permissive public policies from the previous implementation.
DROP POLICY IF EXISTS "Public read whatsapp_config for verification" ON public.whatsapp_config;
DROP POLICY IF EXISTS "Public insert messages"    ON public.messages;
DROP POLICY IF EXISTS "Public read messages"      ON public.messages;
DROP POLICY IF EXISTS "Public upsert contacts"    ON public.contacts;
DROP POLICY IF EXISTS "Public update contacts"    ON public.contacts;
DROP POLICY IF EXISTS "Owner full access whatsapp_config" ON public.whatsapp_config;
DROP POLICY IF EXISTS "Owner full access contacts"        ON public.contacts;
DROP POLICY IF EXISTS "Owner full access messages"        ON public.messages;

-- Drop this migration's own policies too, so the whole file is re-runnable.
DROP POLICY IF EXISTS "Owner manages whatsapp_config" ON public.whatsapp_config;
DROP POLICY IF EXISTS "Owner manages contacts"        ON public.contacts;
DROP POLICY IF EXISTS "Owner manages messages"        ON public.messages;

CREATE POLICY "Owner manages whatsapp_config" ON public.whatsapp_config
  FOR ALL TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
  WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

CREATE POLICY "Owner manages contacts" ON public.contacts
  FOR ALL TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
  WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

CREATE POLICY "Owner manages messages" ON public.messages
  FOR ALL TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
  WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

-- ---------------------------------------------------------------------
-- 6. Realtime
-- ---------------------------------------------------------------------
ALTER TABLE public.messages REPLICA IDENTITY FULL;
ALTER TABLE public.contacts REPLICA IDENTITY FULL;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.contacts;
EXCEPTION WHEN duplicate_object THEN NULL; WHEN undefined_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------
-- 7. Backfill
-- ---------------------------------------------------------------------
-- Give every existing business a config row so the dashboard has something to
-- show immediately after deploying.
INSERT INTO public.whatsapp_config (business_id, verify_token, is_active, auto_reply)
SELECT b.id, 'estatecall_verify', false, true
FROM public.businesses b
WHERE NOT EXISTS (SELECT 1 FROM public.whatsapp_config c WHERE c.business_id = b.id);

-- Seed conversation ordering columns from existing transcripts.
UPDATE public.contacts c
   SET last_message_at = m.max_ts,
       last_inbound_at = m.max_inbound_ts
  FROM (
    SELECT contact_id,
           MAX(timestamp) AS max_ts,
           MAX(timestamp) FILTER (WHERE sender = 'user') AS max_inbound_ts
      FROM public.messages
     GROUP BY contact_id
  ) m
 WHERE m.contact_id = c.id
   AND c.last_message_at IS DISTINCT FROM m.max_ts;

-- Normalise stored phone numbers to digits-only MSISDN form.
-- '+1 555 000' and '1555000' would collapse onto the same value and violate
-- UNIQUE(business_id, phone_number), so merge such contacts first: move their
-- messages onto the surviving row, then drop the now-empty duplicate.
WITH normalised AS (
  SELECT id,
         business_id,
         regexp_replace(phone_number, '[^0-9]', '', 'g') AS digits,
         created_at
    FROM public.contacts
), survivors AS (
  SELECT DISTINCT ON (business_id, digits) id, business_id, digits
    FROM normalised
   ORDER BY business_id, digits, created_at, id
), dupes AS (
  SELECT n.id AS dupe_id, s.id AS keep_id
    FROM normalised n
    JOIN survivors s ON s.business_id = n.business_id AND s.digits = n.digits
   WHERE n.id <> s.id
)
UPDATE public.messages m
   SET contact_id = d.keep_id
  FROM dupes d
 WHERE m.contact_id = d.dupe_id;

DELETE FROM public.contacts c
 WHERE EXISTS (
   SELECT 1 FROM public.contacts o
    WHERE o.business_id = c.business_id
      AND o.id <> c.id
      AND regexp_replace(o.phone_number, '[^0-9]', '', 'g')
        = regexp_replace(c.phone_number, '[^0-9]', '', 'g')
      AND (o.created_at, o.id) < (c.created_at, c.id)
 );

UPDATE public.contacts
   SET phone_number = regexp_replace(phone_number, '[^0-9]', '', 'g')
 WHERE phone_number ~ '[^0-9]';
