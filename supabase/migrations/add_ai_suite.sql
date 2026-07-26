-- =====================================================================
-- AI Agent suite  (ported from wacrm, adapted to business_id tenancy)
-- =====================================================================
-- Adds:
--   ai_configs             one bring-your-own-key AI setup per business
--   ai_knowledge_documents knowledge base entries (FAQ / policy / docs)
--   ai_knowledge_chunks    chunked + full-text indexed for retrieval
--   ai_usage_log           per-call token accounting for the Usage tab
--
-- Providers: google (Gemini), openai, anthropic.
--
-- Retrieval is lexical (Postgres full-text) so it works on any Supabase
-- project with no pgvector setup and no embeddings key.
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. ai_configs
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'google',
  model TEXT NOT NULL DEFAULT 'gemini-2.0-flash',
  api_key TEXT,
  system_prompt TEXT,
  temperature NUMERIC NOT NULL DEFAULT 0.7,
  is_active BOOLEAN NOT NULL DEFAULT false,
  auto_reply_enabled BOOLEAN NOT NULL DEFAULT true,
  auto_reply_max_per_conversation INTEGER NOT NULL DEFAULT 8,
  use_knowledge_base BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Added separately so re-runs on an older copy of this table still upgrade.
ALTER TABLE public.ai_configs ADD COLUMN IF NOT EXISTS temperature        NUMERIC NOT NULL DEFAULT 0.7;
ALTER TABLE public.ai_configs ADD COLUMN IF NOT EXISTS use_knowledge_base BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.ai_configs ADD COLUMN IF NOT EXISTS handoff_keywords   TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

DO $$ BEGIN
  ALTER TABLE public.ai_configs
    ADD CONSTRAINT ai_configs_provider_check CHECK (provider IN ('google', 'openai', 'anthropic'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.ai_configs
    ADD CONSTRAINT ai_configs_max_reply_check
    CHECK (auto_reply_max_per_conversation BETWEEN 1 AND 50);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.ai_configs
    ADD CONSTRAINT ai_configs_temperature_check CHECK (temperature >= 0 AND temperature <= 2);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.touch_ai_configs_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_configs_touch_updated_at ON public.ai_configs;
CREATE TRIGGER ai_configs_touch_updated_at
  BEFORE UPDATE ON public.ai_configs
  FOR EACH ROW EXECUTE FUNCTION public.touch_ai_configs_updated_at();

-- ---------------------------------------------------------------------
-- 2. Knowledge base
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_knowledge_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_business ON public.ai_knowledge_documents (business_id);

CREATE TABLE IF NOT EXISTS public.ai_knowledge_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.ai_knowledge_documents(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_kb_chunks_doc      ON public.ai_knowledge_chunks (document_id);
CREATE INDEX IF NOT EXISTS idx_ai_kb_chunks_business ON public.ai_knowledge_chunks (business_id);

-- Generated full-text column + GIN index power lexical retrieval.
DO $$ BEGIN
  ALTER TABLE public.ai_knowledge_chunks
    ADD COLUMN fts tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_kb_chunks_fts ON public.ai_knowledge_chunks USING GIN (fts);

/**
 * Rank knowledge chunks against a plain-language query.
 *
 * Uses OR semantics rather than websearch_to_tsquery/plainto_tsquery, which
 * AND every term: a real question like "what is your refund policy?" would
 * then match nothing unless the chunk contained *all* those words. We strip
 * punctuation, drop very short tokens, and join with | so any meaningful term
 * can match, letting ts_rank order the results by relevance.
 *
 * SECURITY INVOKER: callers pass their own business_id and the reply engine
 * uses the service role, so there is no privilege escalation here.
 */
CREATE OR REPLACE FUNCTION public.search_ai_knowledge(
  target_business_id UUID,
  query_text TEXT,
  match_limit INTEGER DEFAULT 5
)
RETURNS TABLE (id UUID, document_id UUID, content TEXT, title TEXT, rank REAL)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  terms TEXT;
  tsq tsquery;
BEGIN
  IF query_text IS NULL OR btrim(query_text) = '' THEN
    RETURN;
  END IF;

  -- Keep alphanumeric tokens of 2+ chars, OR them together.
  SELECT string_agg(t, ' | ')
    INTO terms
    FROM (
      SELECT DISTINCT regexp_replace(lower(tok), '[^a-z0-9]', '', 'g') AS t
        FROM unnest(regexp_split_to_array(query_text, '\s+')) AS tok
    ) cleaned
   WHERE length(t) >= 2;

  IF terms IS NULL OR terms = '' THEN
    RETURN;
  END IF;

  -- to_tsquery is strict about syntax; a malformed query must not 500 the
  -- reply engine, so fall back to returning nothing.
  BEGIN
    tsq := to_tsquery('english', terms);
  EXCEPTION WHEN OTHERS THEN
    RETURN;
  END;

  RETURN QUERY
  SELECT c.id,
         c.document_id,
         c.content,
         d.title,
         ts_rank(c.fts, tsq) AS rank
    FROM public.ai_knowledge_chunks c
    JOIN public.ai_knowledge_documents d ON d.id = c.document_id
   WHERE c.business_id = target_business_id
     AND c.fts @@ tsq
   ORDER BY rank DESC
   LIMIT GREATEST(match_limit, 1);
END;
$$;

-- ---------------------------------------------------------------------
-- 3. Usage log
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_usage_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  mode TEXT NOT NULL CHECK (mode IN ('auto_reply', 'draft', 'playground', 'test')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  success BOOLEAN NOT NULL DEFAULT true,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_business_created
  ON public.ai_usage_log (business_id, created_at DESC);

-- ---------------------------------------------------------------------
-- 4. Per-conversation AI state
-- ---------------------------------------------------------------------
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS ai_reply_count       INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS ai_autoreply_disabled BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------
-- 5. Row level security
-- ---------------------------------------------------------------------
ALTER TABLE public.ai_configs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_knowledge_chunks    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_log           ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_configs', 'ai_knowledge_documents', 'ai_knowledge_chunks', 'ai_usage_log'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Owner manages ' || t, t);
    EXECUTE format($f$
      CREATE POLICY %I ON public.%I FOR ALL TO authenticated
        USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
        WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
    $f$, 'Owner manages ' || t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 6. Seed a config row per business so the dashboard has something to show
-- ---------------------------------------------------------------------
INSERT INTO public.ai_configs (business_id, provider, model, is_active)
SELECT b.id, 'google', 'gemini-2.0-flash', false
FROM public.businesses b
WHERE NOT EXISTS (SELECT 1 FROM public.ai_configs c WHERE c.business_id = b.id);
