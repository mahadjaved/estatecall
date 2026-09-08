-- Additive: existing transcripts and conversation/assignment triggers stay intact.
BEGIN;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reply_to_wa_message_id TEXT,
  ADD COLUMN IF NOT EXISTS interactive_payload JSONB,
  ADD COLUMN IF NOT EXISTS customer_reaction TEXT,
  ADD COLUMN IF NOT EXISTS customer_reaction_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS business_reaction TEXT;
COMMENT ON COLUMN public.messages.business_reaction IS
  'One reaction for the shared WhatsApp business number, not one per CRM agent.';
COMMENT ON COLUMN public.messages.customer_reaction_at IS
  'Meta event time, retained on removal to reject stale webhook retries.';
COMMIT;
