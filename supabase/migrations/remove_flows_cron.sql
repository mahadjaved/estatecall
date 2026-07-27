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

-- A flow whose ENTRY node was a wait node now enters at whatever that
-- wait node pointed to.
UPDATE public.flows f
SET entry_node_key = n.config->>'next_node_key'
FROM public.flow_nodes n
WHERE n.flow_id = f.id
  AND n.node_type = 'wait'
  AND f.entry_node_key = n.node_key;

-- Runs currently parked on a wait node are moved forward too, so they
-- don't point at a node that is about to disappear.
UPDATE public.flow_runs r
SET current_node_key = n.config->>'next_node_key'
FROM public.flow_nodes n
WHERE n.flow_id = r.flow_id
  AND n.node_type = 'wait'
  AND r.current_node_key = n.node_key;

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
-- ---------------------------------------------------------------------
ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword',
    'first_inbound_message',
    'inbound_message',
    'new_contact',
    'manual'
  ));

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

-- ---------------------------------------------------------------------
-- 5. Drop the now-meaningless `on_timeout_hours` fallback setting.
-- ---------------------------------------------------------------------
ALTER TABLE public.flows
  ALTER COLUMN fallback_policy
  SET DEFAULT '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_exhaust":"handoff"}'::jsonb;

UPDATE public.flows
SET fallback_policy = fallback_policy - 'on_timeout_hours'
WHERE fallback_policy ? 'on_timeout_hours';
