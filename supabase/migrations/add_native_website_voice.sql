BEGIN;
CREATE TABLE IF NOT EXISTS public.native_voice_configs (
 business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 display_name text NOT NULL DEFAULT 'AI Concierge',
 greeting text NOT NULL DEFAULT 'Hello! I am your AI real estate assistant. How can I help you today?',
 language text NOT NULL DEFAULT 'en',
 stt_provider text NOT NULL DEFAULT 'openai' CHECK (stt_provider IN ('openai','deepgram')),
 stt_model text NOT NULL DEFAULT 'whisper-1', stt_api_key text,
 tts_provider text NOT NULL DEFAULT 'openai' CHECK (tts_provider IN ('openai','elevenlabs','cartesia')),
 tts_model text NOT NULL DEFAULT 'gpt-4o-mini-tts', tts_api_key text,
 voice_id text NOT NULL DEFAULT 'alloy', speech_rate numeric NOT NULL DEFAULT 1 CHECK (speech_rate BETWEEN 0.8 AND 1.2),
 interruptible boolean NOT NULL DEFAULT true,
 silence_timeout integer NOT NULL DEFAULT 30 CHECK (silence_timeout BETWEEN 10 AND 120),
 max_duration integer NOT NULL DEFAULT 300 CHECK (max_duration BETWEEN 30 AND 900),
 max_concurrent integer NOT NULL DEFAULT 3 CHECK (max_concurrent BETWEEN 1 AND 10),
 daily_limit integer NOT NULL DEFAULT 100 CHECK (daily_limit BETWEEN 1 AND 1000),
 accent_color text NOT NULL DEFAULT '#2563eb',
 override_api_key text, overrides jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.native_voice_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 request_id uuid NOT NULL, visitor_id uuid NOT NULL, token_hash text NOT NULL,
 status text NOT NULL DEFAULT 'starting' CHECK (status IN ('starting','connected','completed','cancelled','failed')),
 context_listing_id uuid, chat_context jsonb NOT NULL DEFAULT '[]', transcript jsonb NOT NULL DEFAULT '[]',
 summary text, end_reason text, duration_seconds integer NOT NULL DEFAULT 0,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (business_id, request_id)
);
CREATE INDEX IF NOT EXISTS native_voice_session_business ON public.native_voice_sessions (business_id, created_at DESC);
ALTER TABLE public.native_voice_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.native_voice_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.native_voice_configs, public.native_voice_sessions FROM anon, authenticated;
GRANT ALL ON public.native_voice_configs, public.native_voice_sessions TO service_role;
-- Serialize reservations per tenant. No caller can raise the stored limits.
CREATE OR REPLACE FUNCTION public.reserve_native_voice_session(
 p_business uuid, p_request uuid, p_visitor uuid, p_token_hash text, p_chat jsonb, p_listing uuid DEFAULT NULL
) RETURNS public.native_voice_sessions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cfg public.native_voice_configs; result public.native_voice_sessions; count_today integer; active_count integer; visitor_count integer;
BEGIN
 SELECT * INTO cfg FROM public.native_voice_configs WHERE business_id=p_business FOR UPDATE;
 IF NOT FOUND OR NOT cfg.enabled THEN RAISE EXCEPTION 'voice_disabled'; END IF;
 UPDATE public.native_voice_sessions SET status='failed',end_reason='expired',updated_at=now()
 WHERE business_id=p_business AND status IN ('starting','connected') AND (expires_at<=now() OR (status='starting' AND created_at<=now()-interval '60 seconds'));
 SELECT * INTO result FROM public.native_voice_sessions WHERE business_id=p_business AND request_id=p_request;
 IF FOUND THEN
   IF result.visitor_id <> p_visitor OR result.token_hash <> p_token_hash THEN RAISE EXCEPTION 'request_conflict'; END IF;
   RETURN result;
 END IF;
 SELECT count(*) INTO count_today FROM public.native_voice_sessions WHERE business_id=p_business AND created_at>=date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
 SELECT count(*) INTO active_count FROM public.native_voice_sessions WHERE business_id=p_business AND status IN ('starting','connected');
 SELECT count(*) INTO visitor_count FROM public.native_voice_sessions WHERE business_id=p_business AND visitor_id=p_visitor AND created_at>now()-interval '1 hour';
 IF count_today>=cfg.daily_limit OR active_count>=cfg.max_concurrent OR visitor_count>=10 THEN RAISE EXCEPTION 'voice_limit'; END IF;
 IF p_chat IS NULL OR jsonb_typeof(p_chat) <> 'array' OR jsonb_array_length(p_chat)>20 THEN RAISE EXCEPTION 'invalid_context'; END IF;
 INSERT INTO public.native_voice_sessions (business_id,request_id,visitor_id,token_hash,expires_at,chat_context,context_listing_id)
 VALUES (p_business,p_request,p_visitor,p_token_hash,now()+make_interval(secs=>cfg.max_duration+60),p_chat,p_listing) RETURNING * INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.reserve_native_voice_session(uuid,uuid,uuid,text,jsonb,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_native_voice_session(uuid,uuid,uuid,text,jsonb,uuid) TO service_role;
COMMIT;
