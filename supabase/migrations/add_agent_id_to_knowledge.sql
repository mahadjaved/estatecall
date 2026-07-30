-- Migration: Add agent_id to knowledge tables and update search function
-- This enables bot-specific knowledge documents

-- =====================================================================
-- Add agent_id columns to knowledge tables for bot-specific knowledge
-- =====================================================================

-- Add agent_id column to ai_knowledge_documents if it doesn't exist
DO $$ BEGIN
  ALTER TABLE public.ai_knowledge_documents
    ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES public.agents(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

-- Add agent_id column to ai_knowledge_chunks if it doesn't exist
DO $$ BEGIN
  ALTER TABLE public.ai_knowledge_chunks
    ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES public.agents(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

-- Create indexes for agent-specific knowledge retrieval
CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_agent ON public.ai_knowledge_documents (agent_id);
CREATE INDEX IF NOT EXISTS idx_ai_kb_chunks_agent ON public.ai_knowledge_chunks (agent_id);

-- =====================================================================
-- Update search_ai_knowledge function to support agent-specific knowledge
-- =====================================================================

/**
 * Rank knowledge chunks against a plain-language query.
 *
 * Uses OR semantics rather than websearch_to_tsquery/plainto_tsquery, which
 * AND every term: a real question like "what is your refund policy?" would
 * then match nothing unless the chunk contained *all* those words. We strip
 * punctuation, drop very short tokens, and join with | so any meaningful term
 * can match, letting ts_rank order the results by relevance.
 *
 * When target_agent_id is provided:
 *   - Returns both universal knowledge (agent_id IS NULL) 
 *   - AND agent-specific knowledge (agent_id = target_agent_id)
 *
 * When target_agent_id is NULL:
 *   - Returns only universal knowledge (agent_id IS NULL)
 *
 * SECURITY INVOKER: callers pass their own business_id and the reply engine
 * uses the service role, so there is no privilege escalation here.
 */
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

-- =====================================================================
-- Helper function to sync agent_id from documents to chunks
-- =====================================================================

CREATE OR REPLACE FUNCTION public.sync_agent_knowledge_chunks()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Sync agent_id from documents to chunks
  UPDATE public.ai_knowledge_chunks c
  SET agent_id = d.agent_id
  FROM public.ai_knowledge_documents d
  WHERE d.id = c.document_id
    AND (c.agent_id IS DISTINCT FROM d.agent_id);
END;
$$;
