-- =====================================================================
-- Reconcile a deployed Flows schema with what the application expects.
-- =====================================================================
-- Background: the reporting database names the flow entry pointer
-- `entry_node_id` (the upstream wacrm name), while every code path in
-- this app — `src/lib/flows/engine.ts`, `src/app/api/flows/*`, the
-- builder — reads and writes `entry_node_key`. That mismatch is
-- independent of the cron removal and would stop flows resolving an
-- entry node at all.
--
-- Rather than assume only that one column drifted, this migration
-- converges the whole Flows surface onto the shape in `add_flows.sql`:
--
--   1. rename upstream-named columns  (entry_node_id -> entry_node_key,
--      account_id -> business_id)
--   2. add any missing columns the app reads
--   3. drop the cron leftovers (flow_pending_runs, next_run_at)
--   4. reset the CHECK constraints to the supported value sets
--   5. recreate the increment_flow_execution_count RPC
--   6. re-assert indexes and RLS
--
-- Every step is guarded, so this is safe whether the database came from
-- this repo's add_flows.sql, from wacrm's schema, or from something in
-- between. Idempotent — safe to run more than once.
--
-- Run `check_flows_schema.sql` first if you want to see what it will do.
--
-- ORDER: run AFTER remove_flows_cron.sql (or instead of it — this file
-- repeats the cron cleanup, so either order converges).
-- =====================================================================

-- Nothing to reconcile if Flows was never installed.
DO $$
BEGIN
  IF to_regclass('public.flows') IS NULL THEN
    RAISE EXCEPTION 'public.flows does not exist — run add_flows.sql first.';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Rename upstream (wacrm) column names to the app's names.
--
-- Both are plain renames: same type, same meaning. `entry_node_*` is a
-- TEXT node_key (not a UUID) in both schemas, and wacrm's `account_id`
-- is the tenant root that EstateCall calls `business_id`.
--
-- If BOTH names somehow exist, the app's name wins and the stray one is
-- left alone for a human to look at rather than silently dropped.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('flows',     'entry_node_id', 'entry_node_key'),
      ('flows',     'account_id',    'business_id'),
      ('flow_runs', 'account_id',    'business_id'),
      ('flow_nodes','account_id',    'business_id')
    ) AS t(tbl, from_col, to_col)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN CONTINUE; END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name=r.tbl AND column_name=r.from_col
    ) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name=r.tbl AND column_name=r.to_col
    ) THEN
      EXECUTE format('ALTER TABLE public.%I RENAME COLUMN %I TO %I', r.tbl, r.from_col, r.to_col);
      RAISE NOTICE 'renamed %.% -> %', r.tbl, r.from_col, r.to_col;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 2. Add any column the app reads that this database lacks.
--
-- ADD COLUMN IF NOT EXISTS is already idempotent; the table guard is
-- there so a database missing a whole table fails loudly in step 0
-- rather than confusingly here.
-- ---------------------------------------------------------------------
ALTER TABLE public.flows
  ADD COLUMN IF NOT EXISTS created_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS description      TEXT,
  ADD COLUMN IF NOT EXISTS entry_node_key   TEXT,
  ADD COLUMN IF NOT EXISTS trigger_config   JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS fallback_policy  JSONB NOT NULL DEFAULT
    '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_exhaust":"handoff"}'::jsonb,
  ADD COLUMN IF NOT EXISTS execution_count  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_executed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at       TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.flow_nodes
  ADD COLUMN IF NOT EXISTS config     JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS position_x INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS position_y INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.flow_runs
  ADD COLUMN IF NOT EXISTS current_node_key       TEXT,
  ADD COLUMN IF NOT EXISTS last_prompt_message_id UUID,
  ADD COLUMN IF NOT EXISTS vars                   JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reprompt_count         INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS trigger_event          TEXT,
  ADD COLUMN IF NOT EXISTS started_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_advanced_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS ended_at               TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_reason             TEXT;

ALTER TABLE public.flow_run_events
  ADD COLUMN IF NOT EXISTS node_key   TEXT,
  ADD COLUMN IF NOT EXISTS payload    JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- wacrm's flow_runs carries conversation_id; EstateCall merges
-- conversations into contacts, so the column is unused. Left in place
-- (harmless) but its NOT NULL, if any, would block inserts.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='flow_runs'
      AND column_name='conversation_id' AND is_nullable='NO'
  ) THEN
    ALTER TABLE public.flow_runs ALTER COLUMN conversation_id DROP NOT NULL;
    RAISE NOTICE 'flow_runs.conversation_id is unused here; dropped its NOT NULL';
  END IF;
END $$;

-- messages.interactive_reply_id records which button/list row was tapped.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS interactive_reply_id TEXT;

-- ---------------------------------------------------------------------
-- 3. Cron leftovers (repeat of remove_flows_cron.sql, so running this
--    file alone is enough).
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS public.flow_pending_runs;
DROP INDEX IF EXISTS public.idx_flows_due;
ALTER TABLE public.flows DROP COLUMN IF EXISTS next_run_at;

UPDATE public.flows
SET fallback_policy = fallback_policy - 'on_timeout_hours'
WHERE fallback_policy ? 'on_timeout_hours';

ALTER TABLE public.flows
  ALTER COLUMN fallback_policy
  SET DEFAULT '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_exhaust":"handoff"}'::jsonb;

-- ---------------------------------------------------------------------
-- 4. Reset the CHECK constraints to the supported value sets.
--
-- Rows are migrated to a legal value BEFORE each constraint is added,
-- otherwise ADD CONSTRAINT fails on pre-existing data. wacrm has node
-- types and triggers this app doesn't implement (`assign_conversation`,
-- `update_contact_field`, `create_deal`, …) — those nodes are rewritten
-- to a no-op `end` rather than deleted, so the graph stays intact and
-- the author can see what happened.
-- ---------------------------------------------------------------------

-- 4a. triggers
UPDATE public.flows
SET trigger_type   = 'manual',
    trigger_config = '{}'::jsonb,
    status         = CASE WHEN status = 'active' THEN 'draft' ELSE status END
WHERE trigger_type NOT IN (
  'keyword','first_inbound_message','inbound_message','new_contact','manual'
);

ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword','first_inbound_message','inbound_message','new_contact','manual'
  ));

-- 4b. status
UPDATE public.flows SET status = 'draft'
WHERE status IS NULL OR status NOT IN ('draft','active','archived');

ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_status_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_status_check
  CHECK (status IN ('draft','active','archived'));

-- 4c. node types — unsupported ones become `end`
UPDATE public.flow_nodes
SET node_type = 'end', config = '{}'::jsonb
WHERE node_type NOT IN (
  'start','send_message','send_buttons','send_list','send_media','send_template',
  'collect_input','condition','set_tag','webhook','create_ticket','handoff','end'
);

ALTER TABLE public.flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
ALTER TABLE public.flow_nodes ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start','send_message','send_buttons','send_list','send_media','send_template',
    'collect_input','condition','set_tag','webhook','create_ticket','handoff','end'
  ));

-- 4d. run status — 'timed_out' stays for historical rows
UPDATE public.flow_runs SET status = 'failed'
WHERE status IS NULL
   OR status NOT IN ('active','completed','handed_off','timed_out','failed');

ALTER TABLE public.flow_runs DROP CONSTRAINT IF EXISTS flow_runs_status_check;
ALTER TABLE public.flow_runs ADD CONSTRAINT flow_runs_status_check
  CHECK (status IN ('active','completed','handed_off','timed_out','failed'));

-- 4e. event types — 'waiting'/'timeout' stay for historical rows
UPDATE public.flow_run_events SET event_type = 'error'
WHERE event_type IS NULL
   OR event_type NOT IN (
     'started','node_entered','message_sent','reply_received','waiting',
     'fallback_fired','handoff','timeout','error','completed'
   );

ALTER TABLE public.flow_run_events DROP CONSTRAINT IF EXISTS flow_run_events_event_type_check;
ALTER TABLE public.flow_run_events ADD CONSTRAINT flow_run_events_event_type_check
  CHECK (event_type IN (
    'started','node_entered','message_sent','reply_received','waiting',
    'fallback_fired','handoff','timeout','error','completed'
  ));

-- ---------------------------------------------------------------------
-- 5. The RPC the engine calls on every run start.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_flow_execution_count(p_flow_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.flows
  SET execution_count = execution_count + 1,
      last_executed_at = now()
  WHERE id = p_flow_id;
$$;

GRANT EXECUTE ON FUNCTION public.increment_flow_execution_count(UUID)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. Indexes, the updated_at trigger, and RLS.
--
-- The partial unique index is the engine's concurrency linchpin ("at
-- most one active run per contact"), so it matters that it exists.
-- Creating it can fail if the data already violates it; retire the
-- older duplicates first.
-- ---------------------------------------------------------------------
WITH dupes AS (
  SELECT id, ROW_NUMBER() OVER (
           PARTITION BY business_id, contact_id ORDER BY started_at DESC
         ) AS rn
  FROM public.flow_runs
  WHERE status = 'active'
)
UPDATE public.flow_runs r
SET status = 'failed', ended_at = now(), end_reason = 'duplicate_active_run_reconciled'
FROM dupes d
WHERE r.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_flow_run_per_contact
  ON public.flow_runs (business_id, contact_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_flows_active_trigger
  ON public.flows (business_id, trigger_type) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_flows_business_created
  ON public.flows (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_flow_nodes_flow
  ON public.flow_nodes (flow_id);
CREATE INDEX IF NOT EXISTS idx_flow_runs_active_advanced
  ON public.flow_runs (last_advanced_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_flow_runs_flow_started
  ON public.flow_runs (flow_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_flow_runs_business_started
  ON public.flow_runs (business_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_flow_run_events_run_type
  ON public.flow_run_events (flow_run_id, event_type);
CREATE INDEX IF NOT EXISTS idx_flow_run_events_run_time
  ON public.flow_run_events (flow_run_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_interactive_reply
  ON public.messages (interactive_reply_id) WHERE interactive_reply_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS flow_nodes_flow_id_node_key_key
  ON public.flow_nodes (flow_id, node_key);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname='public' AND p.proname='set_updated_at') THEN
    DROP TRIGGER IF EXISTS flows_set_updated_at ON public.flows;
    CREATE TRIGGER flows_set_updated_at BEFORE UPDATE ON public.flows
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- RLS: viewers read, agents write. Only applied when the membership
-- helper exists, so this file also works on a database that predates
-- add_team_access.sql.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname='public' AND p.proname='is_business_member'
  ) THEN
    RAISE NOTICE 'public.is_business_member() not found; skipping RLS policies.';
    RETURN;
  END IF;

  ALTER TABLE public.flows           ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.flow_nodes      ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.flow_runs       ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.flow_run_events ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS "Members read flows" ON public.flows;
  CREATE POLICY "Members read flows" ON public.flows FOR SELECT TO authenticated
    USING (public.is_business_member(business_id, 'viewer'));

  DROP POLICY IF EXISTS "Agents write flows" ON public.flows;
  CREATE POLICY "Agents write flows" ON public.flows FOR ALL TO authenticated
    USING (public.is_business_member(business_id, 'agent'))
    WITH CHECK (public.is_business_member(business_id, 'agent'));

  DROP POLICY IF EXISTS "Members read flow nodes" ON public.flow_nodes;
  CREATE POLICY "Members read flow nodes" ON public.flow_nodes FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.flows f
                   WHERE f.id = flow_nodes.flow_id
                     AND public.is_business_member(f.business_id, 'viewer')));

  DROP POLICY IF EXISTS "Agents write flow nodes" ON public.flow_nodes;
  CREATE POLICY "Agents write flow nodes" ON public.flow_nodes FOR ALL TO authenticated
    USING (EXISTS (SELECT 1 FROM public.flows f
                   WHERE f.id = flow_nodes.flow_id
                     AND public.is_business_member(f.business_id, 'agent')))
    WITH CHECK (EXISTS (SELECT 1 FROM public.flows f
                        WHERE f.id = flow_nodes.flow_id
                          AND public.is_business_member(f.business_id, 'agent')));

  DROP POLICY IF EXISTS "Members read flow runs" ON public.flow_runs;
  CREATE POLICY "Members read flow runs" ON public.flow_runs FOR SELECT TO authenticated
    USING (public.is_business_member(business_id, 'viewer'));

  DROP POLICY IF EXISTS "Members read flow run events" ON public.flow_run_events;
  CREATE POLICY "Members read flow run events" ON public.flow_run_events FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.flow_runs r
                   WHERE r.id = flow_run_events.flow_run_id
                     AND public.is_business_member(r.business_id, 'viewer')));
END $$;

-- ---------------------------------------------------------------------
-- 7. Report what the database looks like now.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_flows INTEGER; v_nodes INTEGER; v_runs INTEGER; v_bad INTEGER;
BEGIN
  SELECT count(*) INTO v_flows FROM public.flows;
  SELECT count(*) INTO v_nodes FROM public.flow_nodes;
  SELECT count(*) INTO v_runs  FROM public.flow_runs;

  -- edges pointing at a node_key that doesn't exist in the same flow
  SELECT count(*) INTO v_bad
  FROM public.flow_nodes n
  WHERE COALESCE(n.config->>'next_node_key','') <> ''
    AND NOT EXISTS (
      SELECT 1 FROM public.flow_nodes m
      WHERE m.flow_id = n.flow_id AND m.node_key = n.config->>'next_node_key'
    );

  RAISE NOTICE 'Flows schema reconciled: % flow(s), % node(s), % run(s).', v_flows, v_nodes, v_runs;
  IF v_bad > 0 THEN
    RAISE NOTICE '% node(s) have a dangling next_node_key — open those flows in the builder; the validator will point at them.', v_bad;
  END IF;
END $$;
