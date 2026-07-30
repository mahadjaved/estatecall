-- =====================================================================
-- Migration: Fix AI Knowledge Retrieval and Scoping
-- =====================================================================
-- 1. Ensures universal knowledge (agent_id IS NULL) is always retrieved
--    by every single created AI Agent alongside any bot-specific knowledge
--    (agent_id = target_agent_id).
-- 2. Ensures bot-specific knowledge is only retrieved when target_agent_id
--    matches that specific agent (or not at all when target_agent_id IS NULL).
-- 3. Eliminates syntax errors in to_tsquery when natural language queries
--    or test retrieval queries contain stopwords.
-- 4. Syncs agent_id across documents and chunks.
-- =====================================================================

DO $$ BEGIN
  ALTER TABLE public.ai_knowledge_documents
    ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES public.agents(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.ai_knowledge_chunks
    ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES public.agents(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_agent ON public.ai_knowledge_documents (agent_id);
CREATE INDEX IF NOT EXISTS idx_ai_kb_chunks_agent ON public.ai_knowledge_chunks (agent_id);

-- Sync any chunks where agent_id differs from parent document
DO $$ BEGIN
  UPDATE public.ai_knowledge_chunks c
     SET agent_id = d.agent_id
    FROM public.ai_knowledge_documents d
   WHERE c.document_id = d.id
     AND (c.agent_id IS DISTINCT FROM d.agent_id);
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Overload #1: 4-argument search_ai_knowledge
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

  -- Remove non-alphanumeric tokens and tokens that stem to empty tsvector (stopwords)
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
    -- Return both Universal Knowledge (agent_id IS NULL) AND Bot-Specific Knowledge (agent_id = target_agent_id)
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
    -- Return ONLY Universal Knowledge (agent_id IS NULL)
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

-- Overload #2: 3-argument search_ai_knowledge for compatibility with existing code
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

-- Helper function to sync agent_id from documents to chunks
CREATE OR REPLACE FUNCTION public.sync_agent_knowledge_chunks()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.ai_knowledge_chunks c
     SET agent_id = d.agent_id
    FROM public.ai_knowledge_documents d
   WHERE c.document_id = d.id
     AND (c.agent_id IS DISTINCT FROM d.agent_id);
END;
$$;
