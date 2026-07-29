-- =============================================
-- Website Knowledge Import System
-- Tracks crawl jobs, discovered pages, and imported knowledge.
-- =============================================

-- =============================================
-- WEBSITE IMPORT JOBS
-- Tracks each import attempt with status and progress.
-- =============================================
create table if not exists public.website_import_jobs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  website_url text not null,
  status text not null default 'queued' check (status in (
    'queued', 'crawling', 'processing', 'importing', 'completed', 'failed'
  )),
  pages_discovered integer not null default 0,
  pages_processed integer not null default 0,
  pages_imported integer not null default 0,
  pages_failed integer not null default 0,
  pages_skipped integer not null default 0,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

create index if not exists idx_website_import_jobs_business on public.website_import_jobs(business_id);
create index if not exists idx_website_import_jobs_status on public.website_import_jobs(status);

-- =============================================
-- WEBSITE IMPORT PAGES
-- Every discovered page with its crawl state.
-- =============================================
create table if not exists public.website_import_pages (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.website_import_jobs(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  url text not null,
  normalized_url text not null,
  title text,
  page_type text,
  content_hash text,
  raw_content text,
  extracted_content text,
  metadata jsonb default '{}'::jsonb,
  status text not null default 'pending' check (status in (
    'pending', 'crawled', 'processed', 'imported', 'skipped', 'failed'
  )),
  error_message text,
  knowledge_document_id uuid,
  discovered_at timestamptz default now() not null,
  crawled_at timestamptz,
  processed_at timestamptz,
  imported_at timestamptz,
  created_at timestamptz default now() not null
);

create index if not exists idx_website_import_pages_job on public.website_import_pages(job_id);
create index if not exists idx_website_import_pages_business on public.website_import_pages(business_id);
create index if not exists idx_website_import_pages_url on public.website_import_pages(normalized_url);
create index if not exists idx_website_import_pages_status on public.website_import_pages(status);

-- =============================================
-- WEBSITE IMPORT CONFIG
-- Per-business crawl configuration and schedule.
-- =============================================
create table if not exists public.website_import_config (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade unique,
  website_url text,
  auto_refresh text default 'manual' check (auto_refresh in ('manual', 'daily', 'weekly', 'monthly')),
  last_crawl_at timestamptz,
  last_crawl_job_id uuid references public.website_import_jobs(id) on delete set null,
  total_pages_imported integer not null default 0,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

create index if not exists idx_website_import_config_business on public.website_import_config(business_id);

-- =============================================
-- RLS POLICIES
-- =============================================

alter table public.website_import_jobs enable row level security;
alter table public.website_import_pages enable row level security;
alter table public.website_import_config enable row level security;

-- Jobs: business members can view/insert/update.
create policy "Business members can view import jobs"
  on public.website_import_jobs for select
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can insert import jobs"
  on public.website_import_jobs for insert
  with check (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can update import jobs"
  on public.website_import_jobs for update
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can delete import jobs"
  on public.website_import_jobs for delete
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

-- Pages: business members can view.
create policy "Business members can view import pages"
  on public.website_import_pages for select
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can insert import pages"
  on public.website_import_pages for insert
  with check (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can update import pages"
  on public.website_import_pages for update
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can delete import pages"
  on public.website_import_pages for delete
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

-- Config: business members can view/insert/update.
create policy "Business members can view import config"
  on public.website_import_config for select
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can insert import config"
  on public.website_import_config for insert
  with check (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can update import config"
  on public.website_import_config for update
  using (business_id in (select id from public.businesses where user_id = auth.uid()));

create policy "Business members can delete import config"
  on public.website_import_config for delete
  using (business_id in (select id from public.businesses where user_id = auth.uid()));
