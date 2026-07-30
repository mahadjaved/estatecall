-- =====================================================================
-- Website Knowledge Import
-- =====================================================================
-- Adds a DB-backed crawler/import queue that feeds discovered website pages
-- into the existing ai_knowledge_documents / ai_knowledge_chunks tables.
-- Idempotent — safe to run multiple times.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.website_knowledge_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source_url TEXT NOT NULL,
  normalized_url TEXT NOT NULL,
  root_url TEXT NOT NULL,
  root_hostname TEXT NOT NULL,
  sitemap_url TEXT,
  status TEXT NOT NULL DEFAULT 'idle',
  schedule TEXT NOT NULL DEFAULT 'manual',
  crawl_version INTEGER NOT NULL DEFAULT 0,
  pages_discovered INTEGER NOT NULL DEFAULT 0,
  pages_imported INTEGER NOT NULL DEFAULT 0,
  pages_failed INTEGER NOT NULL DEFAULT 0,
  pages_skipped INTEGER NOT NULL DEFAULT 0,
  progress_current INTEGER NOT NULL DEFAULT 0,
  progress_total INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_crawl_at TIMESTAMPTZ,
  next_crawl_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_website_knowledge_imports_business ON public.website_knowledge_imports (business_id);
CREATE INDEX IF NOT EXISTS idx_website_knowledge_imports_due ON public.website_knowledge_imports (next_crawl_at) WHERE schedule <> 'manual';
CREATE INDEX IF NOT EXISTS idx_website_knowledge_imports_status ON public.website_knowledge_imports (status);

DO $$ BEGIN
  ALTER TABLE public.website_knowledge_imports
    ADD CONSTRAINT website_knowledge_imports_status_check
    CHECK (status IN ('idle', 'queued', 'crawling', 'processing', 'importing', 'completed', 'failed'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.website_knowledge_imports
    ADD CONSTRAINT website_knowledge_imports_schedule_check
    CHECK (schedule IN ('manual', 'daily', 'weekly', 'monthly'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.website_knowledge_imports
    ADD CONSTRAINT website_knowledge_imports_counts_check
    CHECK (pages_discovered >= 0 AND pages_imported >= 0 AND pages_failed >= 0 AND pages_skipped >= 0 AND progress_current >= 0 AND progress_total >= 0 AND crawl_version >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS source_hash TEXT;
ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS source_metadata JSONB NOT NULL DEFAULT '{}'::JSONB;
ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS website_import_id UUID REFERENCES public.website_knowledge_imports(id) ON DELETE SET NULL;
ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS crawl_version INTEGER;
ALTER TABLE public.ai_knowledge_documents ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE public.ai_knowledge_documents
    ADD CONSTRAINT ai_knowledge_documents_source_type_check
    CHECK (source_type IN ('manual', 'website_import'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_source_type ON public.ai_knowledge_documents (business_id, source_type);
CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_website_import ON public.ai_knowledge_documents (website_import_id);
CREATE INDEX IF NOT EXISTS idx_ai_kb_docs_source_url ON public.ai_knowledge_documents (business_id, source_url) WHERE source_url IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_kb_docs_website_source_unique
  ON public.ai_knowledge_documents (business_id, source_url)
  WHERE source_type = 'website_import' AND source_url IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.website_knowledge_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_id UUID NOT NULL REFERENCES public.website_knowledge_imports(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  canonical_url TEXT,
  status TEXT NOT NULL DEFAULT 'discovered',
  page_title TEXT,
  page_type TEXT,
  content_hash TEXT,
  text_content TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  structured_data JSONB NOT NULL DEFAULT '{}'::JSONB,
  knowledge_document_id UUID REFERENCES public.ai_knowledge_documents(id) ON DELETE SET NULL,
  http_status INTEGER,
  content_type TEXT,
  skipped_reason TEXT,
  error_message TEXT,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ,
  imported_at TIMESTAMPTZ,
  crawl_version INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT website_knowledge_pages_import_url_key UNIQUE (import_id, url)
);

DO $$ BEGIN
  ALTER TABLE public.website_knowledge_pages
    ADD CONSTRAINT website_knowledge_pages_import_url_key UNIQUE (import_id, url);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_website_knowledge_pages_import ON public.website_knowledge_pages (import_id);
CREATE INDEX IF NOT EXISTS idx_website_knowledge_pages_business ON public.website_knowledge_pages (business_id);
CREATE INDEX IF NOT EXISTS idx_website_knowledge_pages_status ON public.website_knowledge_pages (status);
CREATE INDEX IF NOT EXISTS idx_website_knowledge_pages_hash ON public.website_knowledge_pages (business_id, content_hash) WHERE content_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_website_knowledge_pages_document ON public.website_knowledge_pages (knowledge_document_id);
CREATE INDEX IF NOT EXISTS idx_website_knowledge_pages_version ON public.website_knowledge_pages (import_id, crawl_version);

DO $$ BEGIN
  ALTER TABLE public.website_knowledge_pages
    ADD CONSTRAINT website_knowledge_pages_status_check
    CHECK (status IN ('discovered', 'processing', 'imported', 'unchanged', 'skipped', 'failed', 'deleted'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.touch_website_knowledge_imports_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS website_knowledge_imports_touch_updated_at ON public.website_knowledge_imports;
CREATE TRIGGER website_knowledge_imports_touch_updated_at
  BEFORE UPDATE ON public.website_knowledge_imports
  FOR EACH ROW EXECUTE FUNCTION public.touch_website_knowledge_imports_updated_at();

ALTER TABLE public.website_knowledge_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_knowledge_pages ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS granular_website_imports_select ON public.website_knowledge_imports;
  DROP POLICY IF EXISTS granular_website_imports_modify ON public.website_knowledge_imports;
  DROP POLICY IF EXISTS owner_website_imports_select ON public.website_knowledge_imports;
  DROP POLICY IF EXISTS owner_website_imports_modify ON public.website_knowledge_imports;

  IF to_regprocedure('public.has_business_permission(uuid,text,text)') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY granular_website_imports_select ON public.website_knowledge_imports FOR SELECT TO authenticated USING (public.has_business_permission(business_id, ''ai_agent'', ''view''))';
    EXECUTE 'CREATE POLICY granular_website_imports_modify ON public.website_knowledge_imports FOR ALL TO authenticated USING (public.has_business_permission(business_id, ''ai_agent'', ''full'')) WITH CHECK (public.has_business_permission(business_id, ''ai_agent'', ''full''))';
  ELSE
    EXECUTE 'CREATE POLICY owner_website_imports_select ON public.website_knowledge_imports FOR SELECT TO authenticated USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))';
    EXECUTE 'CREATE POLICY owner_website_imports_modify ON public.website_knowledge_imports FOR ALL TO authenticated USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid())) WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))';
  END IF;
END $$;

DO $$
BEGIN
  DROP POLICY IF EXISTS granular_website_pages_select ON public.website_knowledge_pages;
  DROP POLICY IF EXISTS granular_website_pages_modify ON public.website_knowledge_pages;
  DROP POLICY IF EXISTS owner_website_pages_select ON public.website_knowledge_pages;
  DROP POLICY IF EXISTS owner_website_pages_modify ON public.website_knowledge_pages;

  IF to_regprocedure('public.has_business_permission(uuid,text,text)') IS NOT NULL THEN
    EXECUTE 'CREATE POLICY granular_website_pages_select ON public.website_knowledge_pages FOR SELECT TO authenticated USING (public.has_business_permission(business_id, ''ai_agent'', ''view''))';
    EXECUTE 'CREATE POLICY granular_website_pages_modify ON public.website_knowledge_pages FOR ALL TO authenticated USING (public.has_business_permission(business_id, ''ai_agent'', ''full'')) WITH CHECK (public.has_business_permission(business_id, ''ai_agent'', ''full''))';
  ELSE
    EXECUTE 'CREATE POLICY owner_website_pages_select ON public.website_knowledge_pages FOR SELECT TO authenticated USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))';
    EXECUTE 'CREATE POLICY owner_website_pages_modify ON public.website_knowledge_pages FOR ALL TO authenticated USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid())) WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))';
  END IF;
END $$;
