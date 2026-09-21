BEGIN;
CREATE TABLE IF NOT EXISTS public.voice_configs (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  widget_enabled boolean NOT NULL DEFAULT false,
  dograh_origin text NOT NULL DEFAULT 'https://api.dograh.com',
  trigger_id uuid,
  widget_script_url text,
  api_key text,
  override_api_key text,
  bridge_key text NOT NULL,
  overrides jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(overrides) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.voice_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  request_id uuid,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  phone_number text,
  workflow_run_id text,
  direction text NOT NULL DEFAULT 'outbound' CHECK (direction IN ('inbound','outbound','web')),
  status text NOT NULL DEFAULT 'initiating' CHECK (status IN ('initiating','initiated','completed','failed','unknown')),
  summary text,
  transcript text,
  duration_seconds numeric CHECK (duration_seconds >= 0),
  recording_url text,
  transcript_url text,
  session_token_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, request_id),
  UNIQUE (business_id, workflow_run_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS voice_calls_session ON public.voice_calls (business_id, session_token_hash) WHERE session_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS voice_calls_business_created ON public.voice_calls (business_id, created_at DESC);
-- Secrets and transcripts are accessible only through permission-checked server routes.
ALTER TABLE public.voice_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voice_configs, public.voice_calls FROM anon, authenticated;
GRANT ALL ON public.voice_configs, public.voice_calls TO service_role;
COMMIT;
