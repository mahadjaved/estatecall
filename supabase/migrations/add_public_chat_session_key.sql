-- Apply before deploying the server-side public transcript writer.
-- Existing transcript IDs and legacy duplicate sessions are preserved.
ALTER TABLE public.chat_logs ADD COLUMN IF NOT EXISTS public_session_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS chat_logs_public_session_key
  ON public.chat_logs (business_id, public_session_id);
