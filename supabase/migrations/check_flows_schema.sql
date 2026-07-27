-- =====================================================================
-- READ-ONLY diagnostic: how does this database's Flows schema compare
-- with what the application code expects?
-- =====================================================================
-- Changes nothing. Run it in the Supabase SQL editor and read the
-- `verdict` column.
--
--   OK        — matches what the app expects
--   MISSING   — the app needs it and it isn't there
--   RENAME    — present under the upstream wacrm name
--   EXTRA     — present but unused by the app (usually harmless)
--
-- Anything not OK is fixed by `reconcile_flows_schema.sql`.
-- =====================================================================

WITH expected(tbl, col) AS (
  VALUES
    ('flows','id'),('flows','business_id'),('flows','created_by'),('flows','name'),
    ('flows','description'),('flows','status'),('flows','trigger_type'),
    ('flows','trigger_config'),('flows','entry_node_key'),('flows','fallback_policy'),
    ('flows','execution_count'),('flows','last_executed_at'),('flows','created_at'),
    ('flows','updated_at'),
    ('flow_nodes','id'),('flow_nodes','flow_id'),('flow_nodes','node_key'),
    ('flow_nodes','node_type'),('flow_nodes','config'),('flow_nodes','position_x'),
    ('flow_nodes','position_y'),('flow_nodes','created_at'),
    ('flow_runs','id'),('flow_runs','flow_id'),('flow_runs','business_id'),
    ('flow_runs','contact_id'),('flow_runs','status'),('flow_runs','current_node_key'),
    ('flow_runs','last_prompt_message_id'),('flow_runs','vars'),
    ('flow_runs','reprompt_count'),('flow_runs','trigger_event'),
    ('flow_runs','started_at'),('flow_runs','last_advanced_at'),
    ('flow_runs','ended_at'),('flow_runs','end_reason'),
    ('flow_run_events','id'),('flow_run_events','flow_run_id'),
    ('flow_run_events','event_type'),('flow_run_events','node_key'),
    ('flow_run_events','payload'),('flow_run_events','created_at')
),
actual AS (
  SELECT table_name::text tbl, column_name::text col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name IN ('flows','flow_nodes','flow_runs','flow_run_events','flow_pending_runs')
),
-- upstream wacrm names for things the app calls something else
aliases(tbl, expected_col, wacrm_col) AS (
  VALUES
    ('flows','entry_node_key','entry_node_id'),
    ('flows','business_id','account_id'),
    ('flow_runs','business_id','account_id')
)
SELECT * FROM (
  -- columns the app needs
  SELECT
    e.tbl AS table_name,
    e.col AS column_name,
    CASE
      WHEN a.col IS NOT NULL THEN 'OK'
      WHEN al.wacrm_col IS NOT NULL AND EXISTS (
        SELECT 1 FROM actual x WHERE x.tbl = e.tbl AND x.col = al.wacrm_col
      ) THEN 'RENAME  <- ' || al.wacrm_col
      WHEN NOT EXISTS (SELECT 1 FROM actual x WHERE x.tbl = e.tbl) THEN 'MISSING (no such table)'
      ELSE 'MISSING'
    END AS verdict
  FROM expected e
  LEFT JOIN actual a  ON a.tbl = e.tbl AND a.col = e.col
  LEFT JOIN aliases al ON al.tbl = e.tbl AND al.expected_col = e.col

  UNION ALL

  -- columns present that the app never reads
  SELECT a.tbl, a.col, 'EXTRA (unused by the app)'
  FROM actual a
  LEFT JOIN expected e ON e.tbl = a.tbl AND e.col = a.col
  WHERE e.col IS NULL

  UNION ALL

  -- the cron leftovers, which should be gone
  SELECT 'flow_pending_runs', '(whole table)',
         CASE WHEN to_regclass('public.flow_pending_runs') IS NULL
              THEN 'OK (already removed)' ELSE 'EXTRA (cron leftover — drop it)' END

  UNION ALL

  SELECT 'flows', 'next_run_at',
         CASE WHEN EXISTS (SELECT 1 FROM actual WHERE tbl='flows' AND col='next_run_at')
              THEN 'EXTRA (cron leftover — drop it)' ELSE 'OK (already removed)' END

  UNION ALL

  -- the RPC the engine calls on every run start
  SELECT 'FUNCTION', 'increment_flow_execution_count',
         CASE WHEN EXISTS (
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname='public' AND p.proname='increment_flow_execution_count'
         ) THEN 'OK' ELSE 'MISSING' END

  UNION ALL

  -- values the CHECK constraints must accept
  SELECT 'CHECK', 'flows.trigger_type',
         COALESCE((SELECT pg_get_constraintdef(oid) FROM pg_constraint
                   WHERE conrelid='public.flows'::regclass AND conname LIKE '%trigger_type%' LIMIT 1),
                  'none')

  UNION ALL

  SELECT 'CHECK', 'flow_nodes.node_type',
         COALESCE((SELECT pg_get_constraintdef(oid) FROM pg_constraint
                   WHERE conrelid='public.flow_nodes'::regclass AND conname LIKE '%node_type%' LIMIT 1),
                  'none')
) r
ORDER BY
  CASE WHEN verdict LIKE 'OK%' THEN 2 ELSE 1 END,  -- problems first
  table_name, column_name;
