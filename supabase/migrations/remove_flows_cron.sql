-- =====================================================================
-- Remove the cron feature from Flows.
-- =====================================================================
-- The flow engine no longer has a periodic tick. `/api/flows/cron` and
-- the `vercel.json` cron entry are gone, and with them the three things
-- that tick drove:
--
--   1. `wait` nodes            — parked a run in `flow_pending_runs`
--                                until the cron resumed it.
--   2. the `schedule` trigger  — fanned a flow out to contacts when
--                                `flows.next_run_at` came due.
--   3. the idle-run sweep      — retired runs idle past the
--                                `on_timeout_hours` fallback setting.
--
-- Every other trigger (keyword, first_inbound_message, inbound_message,
-- new_contact, manual) and every other node type is untouched: they all
-- run synchronously off the inbound-message path and never needed a
-- timer.
--
-- Existing rows are migrated rather than dropped:
--   * saved `wait` nodes are rewritten to pass straight through to the
--     step they pointed at, so the surrounding graph keeps working;
--   * `schedule` flows become `manual` drafts, since nothing would ever
--     fire them again and leaving them `active` would be a silent
--     no-op.
--
-- Run AFTER add_flows.sql. Idempotent — safe to run multiple times.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Rewire saved `wait` nodes out of their graphs.
--
-- A wait node is a pass-through: it has exactly one `next_node_key`.
-- Anything pointing AT the wait node is repointed at whatever the wait
-- node pointed to, then the node itself is deleted.
--
-- Edges live inside `config` JSONB and each node type stores them
-- differently, so every shape is handled:
--   * single-out nodes   → config->>'next_node_key'
--   * condition          → config->>'true_next' / 'false_next'
--   * send_buttons       → config->'buttons'[*]->>'next_node_key'
--   * send_list          → config->'sections'[*]->'rows'[*]->>'next_node_key'
--
-- Chains of consecutive wait nodes resolve because the loop repeats
-- until no edge points at a wait node any more.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_changed INTEGER;
  v_guard   INTEGER := 0;
BEGIN
  LOOP
    v_guard := v_guard + 1;
    -- Defensive: a `wait` node whose next_node_key points back at
    -- itself would otherwise spin here forever.
    EXIT WHEN v_guard > 50;

    v_changed := 0;

    -- ---- single-out edges ----
    WITH w AS (
      SELECT flow_id, node_key, config->>'next_node_key' AS target
      FROM public.flow_nodes
      WHERE node_type = 'wait'
    )
    UPDATE public.flow_nodes n
    SET config = jsonb_set(n.config, '{next_node_key}', to_jsonb(COALESCE(w.target, '')))
    FROM w
    WHERE n.flow_id = w.flow_id
      AND n.node_type <> 'wait'
      AND n.config->>'next_node_key' = w.node_key;
    GET DIAGNOSTICS v_changed = ROW_COUNT;

    -- ---- condition: true branch ----
    WITH w AS (
      SELECT flow_id, node_key, config->>'next_node_key' AS target
      FROM public.flow_nodes
      WHERE node_type = 'wait'
    )
    UPDATE public.flow_nodes n
    SET config = jsonb_set(n.config, '{true_next}', to_jsonb(COALESCE(w.target, '')))
    FROM w
    WHERE n.flow_id = w.flow_id
      AND n.node_type = 'condition'
      AND n.config->>'true_next' = w.node_key;
    v_changed := v_changed + COALESCE((SELECT 1 WHERE FOUND), 0);

    -- ---- condition: false branch ----
    WITH w AS (
      SELECT flow_id, node_key, config->>'next_node_key' AS target
      FROM public.flow_nodes
      WHERE node_type = 'wait'
    )
    UPDATE public.flow_nodes n
    SET config = jsonb_set(n.config, '{false_next}', to_jsonb(COALESCE(w.target, '')))
    FROM w
    WHERE n.flow_id = w.flow_id
      AND n.node_type = 'condition'
      AND n.config->>'false_next' = w.node_key;
    v_changed := v_changed + COALESCE((SELECT 1 WHERE FOUND), 0);

    -- ---- send_buttons: rebuild the button array ----
    WITH w AS (
      SELECT flow_id, node_key, config->>'next_node_key' AS target
      FROM public.flow_nodes
      WHERE node_type = 'wait'
    ),
    rebuilt AS (
      SELECT n.id,
             jsonb_set(
               n.config,
               '{buttons}',
               (
                 SELECT jsonb_agg(
                          CASE
                            WHEN w.node_key IS NOT NULL
                              THEN jsonb_set(b, '{next_node_key}', to_jsonb(COALESCE(w.target, '')))
                            ELSE b
                          END
                          ORDER BY ord
                        )
                 FROM jsonb_array_elements(n.config->'buttons') WITH ORDINALITY AS e(b, ord)
                 LEFT JOIN w ON w.flow_id = n.flow_id AND w.node_key = b->>'next_node_key'
               )
             ) AS new_config
      FROM public.flow_nodes n
      WHERE n.node_type = 'send_buttons'
        AND jsonb_typeof(n.config->'buttons') = 'array'
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(n.config->'buttons') AS b
          JOIN w ON w.flow_id = n.flow_id AND w.node_key = b->>'next_node_key'
        )
    )
    UPDATE public.flow_nodes n
    SET config = r.new_config
    FROM rebuilt r
    WHERE n.id = r.id;
    v_changed := v_changed + COALESCE((SELECT 1 WHERE FOUND), 0);

    -- ---- send_list: rebuild sections -> rows ----
    WITH w AS (
      SELECT flow_id, node_key, config->>'next_node_key' AS target
      FROM public.flow_nodes
      WHERE node_type = 'wait'
    ),
    rebuilt AS (
      SELECT n.id,
             jsonb_set(
               n.config,
               '{sections}',
               (
                 SELECT jsonb_agg(
                          jsonb_set(
                            s,
                            '{rows}',
                            COALESCE(
                              (
                                SELECT jsonb_agg(
                                         CASE
                                           WHEN w.node_key IS NOT NULL
                                             THEN jsonb_set(r, '{next_node_key}', to_jsonb(COALESCE(w.target, '')))
                                           ELSE r
                                         END
                                         ORDER BY rord
                                       )
                                FROM jsonb_array_elements(s->'rows') WITH ORDINALITY AS re(r, rord)
                                LEFT JOIN w ON w.flow_id = n.flow_id AND w.node_key = r->>'next_node_key'
                              ),
                              '[]'::jsonb
                            )
                          )
                          ORDER BY sord
                        )
                 FROM jsonb_array_elements(n.config->'sections') WITH ORDINALITY AS se(s, sord)
               )
             ) AS new_config
      FROM public.flow_nodes n
      WHERE n.node_type = 'send_list'
        AND jsonb_typeof(n.config->'sections') = 'array'
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(n.config->'sections') AS s,
               jsonb_array_elements(s->'rows') AS r
          JOIN w ON w.flow_id = n.flow_id AND w.node_key = r->>'next_node_key'
        )
    )
    UPDATE public.flow_nodes n
    SET config = r.new_config
    FROM rebuilt r
    WHERE n.id = r.id;
    v_changed := v_changed + COALESCE((SELECT 1 WHERE FOUND), 0);

    EXIT WHEN v_changed = 0;
  END LOOP;
END $$;

-- Resolve every wait node to its FINAL non-wait target.
--
-- The loop above collapses chains for edges held inside node configs,
-- because it repeats until nothing changes. The two pointers below
-- (`flows`' entry node and `flow_runs.current_node_key`) are updated
-- once, so a single hop is not enough: for a chain `w1 -> w2 -> real`,
-- hopping once leaves the pointer on `w2`, which is then deleted and
-- the pointer dangles. Walk the chain to the end instead.
--
-- `depth < 50` bounds the walk so a wait node pointing at itself (or a
-- cycle of waits) terminates instead of recursing forever.
CREATE TEMP TABLE _wait_resolution ON COMMIT DROP AS
WITH RECURSIVE w AS (
  SELECT flow_id, node_key, config->>'next_node_key' AS target
  FROM public.flow_nodes
  WHERE node_type = 'wait'
),
walk AS (
  SELECT w.flow_id, w.node_key AS origin, w.target AS cur, 1 AS depth
  FROM w
  UNION ALL
  -- Keep stepping only while the current target is itself a wait node.
  SELECT p.flow_id, p.origin, w.target, p.depth + 1
  FROM walk p
  JOIN w ON w.flow_id = p.flow_id AND w.node_key = p.cur
  WHERE p.depth < 50
)
SELECT DISTINCT ON (flow_id, origin)
  flow_id, origin, cur AS final_target
FROM walk
ORDER BY flow_id, origin, depth DESC;

-- A flow whose ENTRY node was a wait node now enters at the first real
-- node after it.
--
-- The entry-pointer column is named `entry_node_key` by this repo's
-- add_flows.sql, but databases provisioned from the upstream wacrm
-- schema call it `entry_node_id` (same meaning: a TEXT node_key, not a
-- UUID). Detect which one this database has and update accordingly, so
-- the migration runs on both. A database with neither is skipped rather
-- than erroring.
DO $$
DECLARE
  v_col TEXT;
BEGIN
  SELECT column_name INTO v_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'flows'
    AND column_name IN ('entry_node_key', 'entry_node_id')
  ORDER BY CASE column_name WHEN 'entry_node_key' THEN 0 ELSE 1 END
  LIMIT 1;

  IF v_col IS NULL THEN
    RAISE NOTICE 'public.flows has no entry-node column; skipping entry-node rewiring.';
    RETURN;
  END IF;

  EXECUTE format($f$
    UPDATE public.flows f
    SET %I = wr.final_target
    FROM _wait_resolution wr
    WHERE wr.flow_id = f.id
      AND f.%I = wr.origin
  $f$, v_col, v_col);
END $$;

-- Runs currently parked on a wait node are moved forward too, so they
-- don't point at a node that is about to disappear.
UPDATE public.flow_runs r
SET current_node_key = wr.final_target
FROM _wait_resolution wr
WHERE wr.flow_id = r.flow_id
  AND r.current_node_key = wr.origin;

-- The wait nodes themselves are now unreferenced.
DELETE FROM public.flow_nodes WHERE node_type = 'wait';

-- ---------------------------------------------------------------------
-- 2. Retire `schedule` flows.
--
-- Nothing fires them any more, so leaving one `active` would look live
-- while doing nothing. They become manual drafts the author can either
-- run by hand or rebuild on a supported trigger.
-- ---------------------------------------------------------------------
UPDATE public.flows
SET trigger_type   = 'manual',
    trigger_config = '{}'::jsonb,
    status         = CASE WHEN status = 'active' THEN 'draft' ELSE status END
WHERE trigger_type = 'schedule';

-- ---------------------------------------------------------------------
-- 3. Drop the wait-step queue and the schedule bookkeeping column.
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS public.flow_pending_runs;

DROP INDEX IF EXISTS public.idx_flows_due;

ALTER TABLE public.flows DROP COLUMN IF EXISTS next_run_at;

-- ---------------------------------------------------------------------
-- 4. Tighten the CHECK constraints so the removed values can't come
--    back in through a hand-written INSERT.
--
-- `flow_runs.status` keeps 'timed_out' and `flow_run_events.event_type`
-- keeps 'waiting' / 'timeout': nothing writes them any more, but
-- historical rows still hold them and the run-history UI still renders
-- them.
--
-- ADD CONSTRAINT fails outright if ANY existing row violates it. A
-- database carrying node types or triggers this app never implemented
-- (a wacrm-shaped one has `create_deal`, `assign_conversation`, …) would
-- therefore abort the whole migration. Those rows are not this file's
-- business, so each constraint is added only when the data already
-- satisfies it; otherwise it is skipped with a NOTICE pointing at
-- reconcile_flows_schema.sql, which migrates the offending rows first.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_bad INTEGER;
BEGIN
  SELECT count(*) INTO v_bad FROM public.flows
  WHERE trigger_type NOT IN (
    'keyword','first_inbound_message','inbound_message','new_contact','manual'
  );

  IF v_bad > 0 THEN
    RAISE NOTICE
      'Skipping flows.trigger_type CHECK: % row(s) use a trigger this app does not support. Run reconcile_flows_schema.sql.',
      v_bad;
  ELSE
    ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
    ALTER TABLE public.flows ADD CONSTRAINT flows_trigger_type_check
      CHECK (trigger_type IN (
        'keyword',
        'first_inbound_message',
        'inbound_message',
        'new_contact',
        'manual'
      ));
  END IF;

  SELECT count(*) INTO v_bad FROM public.flow_nodes
  WHERE node_type NOT IN (
    'start','send_message','send_buttons','send_list','send_media','send_template',
    'collect_input','condition','set_tag','webhook','create_ticket','handoff','end'
  );

  IF v_bad > 0 THEN
    RAISE NOTICE
      'Skipping flow_nodes.node_type CHECK: % row(s) use a node type this app does not implement. Run reconcile_flows_schema.sql.',
      v_bad;
  ELSE
    ALTER TABLE public.flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
    ALTER TABLE public.flow_nodes ADD CONSTRAINT flow_nodes_node_type_check
      CHECK (node_type IN (
        'start',
        'send_message',
        'send_buttons',
        'send_list',
        'send_media',
        'send_template',
        'collect_input',
        'condition',
        'set_tag',
        'webhook',
        'create_ticket',
        'handoff',
        'end'
      ));
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 5. Drop the now-meaningless `on_timeout_hours` fallback setting.
-- ---------------------------------------------------------------------
ALTER TABLE public.flows
  ALTER COLUMN fallback_policy
  SET DEFAULT '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_exhaust":"handoff"}'::jsonb;

UPDATE public.flows
SET fallback_policy = fallback_policy - 'on_timeout_hours'
WHERE fallback_policy ? 'on_timeout_hours';
