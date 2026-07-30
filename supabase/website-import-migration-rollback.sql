-- =============================================
-- Website Knowledge Import System
-- Rollback Migration
-- Removes all tables, indexes, and RLS policies
-- created by website-import-migration.sql
-- =============================================

-- =============================================
-- DROP TABLES (in dependency order)
-- CASCADE handles any remaining FK references.
-- =============================================

-- website_import_pages references website_import_jobs (job_id)
-- and businesses (business_id).
drop table if exists public.website_import_pages cascade;

-- website_import_config references website_import_jobs (last_crawl_job_id)
-- and businesses (business_id).
drop table if exists public.website_import_config cascade;

-- website_import_jobs references businesses (business_id)
-- and auth.users (created_by).
drop table if exists public.website_import_jobs cascade;

-- =============================================
-- Confirmation
-- =============================================

-- Verify the tables are gone. The following queries
-- should each return 0 rows after this migration runs.
-- (Left commented out so they don't execute automatically.)

-- select count(*) as remaining_tables
-- from information_schema.tables
-- where table_schema = 'public'
--   and table_name in (
--     'website_import_jobs',
--     'website_import_pages',
--     'website_import_config'
--   );
