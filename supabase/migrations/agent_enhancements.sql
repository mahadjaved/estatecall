-- =====================================================================
-- Agent enhancements:
--   * description column on agents
--   * knowledge documents can be scoped to a specific agent (agent_id)
--   * per-channel default agent selection (websites, whatsapp)
--   * auto-switch to listing-specific agent in conversations
-- =====================================================================
-- Idempotent — safe to run multiple times.
-- =====================================================================

-- 1. Agents: optional description and a "knowledge" prompt field alongside system_prompt
ALTER TABLE public.agents ADD COLUMN IF NOT EXISTS description TEXT;

-- 2. Per-agent knowledge documents
ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES public.agents(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_agent ON public.ai_knowledge_documents (agent_id);

-- Replicate agent scoping to chunks via a backfill; new chunks inherit from their document.
ALTER TABLE public.ai_knowledge_chunks ADD COLUMN IF NOT EXISTS agent_id UUID;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ai_knowledge_chunks' AND column_name = 'agent_id'
  ) THEN
    UPDATE public.ai_knowledge_chunks c
       SET agent_id = d.agent_id
      FROM public.ai_knowledge_documents d
     WHERE c.document_id = d.id
       AND c.agent_id IS DISTINCT FROM d.agent_id;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_kb_chunks_agent ON public.ai_knowledge_chunks (agent_id);

-- Update the FTS-based search function to optionally filter by agent_id and
-- include business-wide (agent_id IS NULL) documents as a fallback so global
-- knowledge always applies alongside an agent's private knowledge.
CREATE OR REPLACE FUNCTION public.search_ai_knowledge(
  target_business_id UUID,
  query_text TEXT,
  match_limit INTEGER DEFAULT 5,
  target_agent_id UUID DEFAULT NULL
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

  SELECT string_agg(t, ' | ')
    INTO terms
    FROM (
      SELECT DISTINCT regexp_replace(lower(tok), '[^a-z0-9]', '', 'g') AS t
        FROM unnest(regexp_split_to_array(query_text, '\s+')) AS tok
    ) cleaned
   WHERE length(t) >= 2
     AND to_tsvector('english', t) != ''::tsvector;

  IF terms IS NULL OR terms = '' THEN
    BEGIN
      tsq := plainto_tsquery('english', query_text);
    EXCEPTION WHEN OTHERS THEN
      RETURN;
    END;
  ELSE
    BEGIN
      tsq := to_tsquery('english', terms);
    EXCEPTION WHEN OTHERS THEN
      BEGIN
        tsq := plainto_tsquery('english', query_text);
      EXCEPTION WHEN OTHERS THEN
        RETURN;
      END;
    END;
  END IF;

  IF tsq IS NULL OR tsq = ''::tsquery THEN
    RETURN;
  END IF;

  IF target_agent_id IS NOT NULL THEN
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
       AND (c.agent_id IS NULL OR c.agent_id = target_agent_id)
     ORDER BY rank DESC
     LIMIT GREATEST(match_limit, 1);
  ELSE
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
       AND c.agent_id IS NULL
     ORDER BY rank DESC
     LIMIT GREATEST(match_limit, 1);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.search_ai_knowledge(
  target_business_id UUID,
  query_text TEXT,
  match_limit INTEGER DEFAULT 5
)
RETURNS TABLE (id UUID, document_id UUID, content TEXT, title TEXT, rank REAL)
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT * FROM public.search_ai_knowledge(target_business_id, query_text, match_limit, NULL::UUID);
END;
$$;

-- 3. Per-channel default agents:
--    - websites already have agent_id on the websites table; we keep using that.
--    - whatsapp_config gets an ai_agent_id for the default WhatsApp bot persona.
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS ai_agent_id UUID REFERENCES public.agents(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_wa_config_ai_agent ON public.whatsapp_config (ai_agent_id);

-- ai_configs also gets a default agent_id fallback for legacy / widget traffic
-- that has no website context (e.g. the demo widget).
ALTER TABLE public.ai_configs ADD COLUMN IF NOT EXISTS default_agent_id UUID REFERENCES public.agents(id) ON DELETE SET NULL;

-- Helper: keep ai_knowledge_chunks.agent_id in sync with their parent document.
-- Used by the UI when attaching/detaching documents to/from agents.
CREATE OR REPLACE FUNCTION public.sync_agent_knowledge_chunks()
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.ai_knowledge_chunks c
     SET agent_id = d.agent_id
    FROM public.ai_knowledge_documents d
   WHERE c.document_id = d.id
     AND c.agent_id IS DISTINCT FROM d.agent_id;
END;
$$;

-- 4. RLS — existing policies already scope by business_id owner; the new columns
--    inherit those policies because they live on already-policy-protected tables.
--    Ensure the chunks table is also RLS-protected (it was added in add_ai_suite).
ALTER TABLE public.ai_knowledge_chunks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner manages ai_knowledge_chunks" ON public.ai_knowledge_chunks;
CREATE POLICY "Owner manages ai_knowledge_chunks" ON public.ai_knowledge_chunks FOR ALL TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
  WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

-- 5. RLS for whatsapp_config (it was previously missing explicit policies but
--    only ever accessed server-side with the service role; harmless to add).
ALTER TABLE public.whatsapp_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner manages whatsapp_config" ON public.whatsapp_config;
CREATE POLICY "Owner manages whatsapp_config" ON public.whatsapp_config FOR ALL TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
  WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));
