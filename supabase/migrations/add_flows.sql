-- =====================================================================
-- Flows (automations) — ported from wacrm (migrations 010 / 012 / 016 /
-- the account-scoped RLS half of 017, plus the wait-queue idea from
-- 006_automations.sql).
-- =====================================================================
-- A flow is a stateful, branching WhatsApp bot:
--
--   flows            one row per authored bot: trigger + entry node +
--                    fallback policy + status.
--   flow_nodes       the graph. Edges live INSIDE each node's `config`
--                    JSONB (each button row carries its own
--                    `next_node_key`), keyed by the stable string
--                    `node_key` rather than the UUID so flows can be
--                    cloned/templated without rewriting references.
--   flow_runs        per-contact runtime state machine. The partial
--                    unique index `idx_one_active_flow_run_per_contact`
--                    guarantees at most one ACTIVE run per contact, so
--                    two concurrent webhook deliveries can't both start
--                    one — the second INSERT raises 23505 and the
--                    runner exits.
--   flow_run_events  append-only audit. Powers both runner idempotency
--                    (refuses to advance twice on one wa_message_id)
--                    and the run-history UI.
--   flow_pending_runs  wait-step queue, drained by /api/flows/cron.
--
-- EstateCall differences from wacrm, and why:
--   * Tenancy is `business_id` (our tenant root) instead of
--     `account_id`; membership is checked with the existing
--     `public.is_business_member(business_id, min_role)` helper from
--     add_team_access.sql.
--   * We have no separate `conversations` table — `contacts` carries
--     conversation state — so a run stores only `contact_id`.
--   * `messages.wa_message_id` is our Meta message id column.
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- 0. messages: record which button / list row the customer tapped.
--    Meta reply ids are arbitrary author-chosen strings, so no FK.
-- ---------------------------------------------------------------------
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS interactive_reply_id TEXT;

CREATE INDEX IF NOT EXISTS idx_messages_interactive_reply
  ON public.messages (interactive_reply_id)
  WHERE interactive_reply_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 1. flows
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- Author. Kept for audit/attribution only; tenancy is business_id.
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'archived')),
  trigger_type TEXT NOT NULL
    CHECK (trigger_type IN (
      'keyword',
      'first_inbound_message',
      'inbound_message',
      'new_contact',
      'schedule',
      'manual'
    )),
  trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- References flow_nodes.node_key (a string, not a UUID). NULL while
  -- authoring; required before activation, enforced by the validator
  -- rather than the DB so drafts can always save.
  entry_node_key TEXT,
  fallback_policy JSONB NOT NULL DEFAULT
    '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_timeout_hours":24,"on_exhaust":"handoff"}'::jsonb,
  execution_count INTEGER NOT NULL DEFAULT 0,
  last_executed_at TIMESTAMPTZ,
  -- Schedule triggers only: when the cron should next fire this flow.
  next_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The runner's hot path is "active flows for this business by trigger".
CREATE INDEX IF NOT EXISTS idx_flows_active_trigger
  ON public.flows (business_id, trigger_type)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_flows_business_created
  ON public.flows (business_id, created_at DESC);

-- Cron sweep for schedule-triggered flows.
CREATE INDEX IF NOT EXISTS idx_flows_due
  ON public.flows (next_run_at)
  WHERE status = 'active' AND trigger_type = 'schedule';

DROP TRIGGER IF EXISTS flows_set_updated_at ON public.flows;
CREATE TRIGGER flows_set_updated_at BEFORE UPDATE ON public.flows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------
-- 2. flow_nodes
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flow_nodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  node_key TEXT NOT NULL,
  node_type TEXT NOT NULL CHECK (node_type IN (
    'start',
    'send_message',
    'send_buttons',
    'send_list',
    'send_media',
    'send_template',
    'collect_input',
    'condition',
    'set_tag',
    'wait',
    'webhook',
    'create_ticket',
    'handoff',
    'end'
  )),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Canvas coordinates. Zero for every node of a flow means "never
  -- laid out" and the builder runs dagre auto-layout once on open.
  position_x INTEGER NOT NULL DEFAULT 0,
  position_y INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (flow_id, node_key)
);

CREATE INDEX IF NOT EXISTS idx_flow_nodes_flow ON public.flow_nodes (flow_id);

-- ---------------------------------------------------------------------
-- 3. flow_runs
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- SET NULL, not CASCADE: deleting a contact must not erase the audit
  -- trail of what the bot did.
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN (
    'active',           -- awaiting customer input, or parked at a wait step
    'completed',        -- reached an end node
    'handed_off',       -- ended via a handoff node / exhausted fallback
    'timed_out',        -- swept by cron after fallback_policy.on_timeout_hours
    'failed'            -- runner hit an unrecoverable error
  )),
  current_node_key TEXT,
  last_prompt_message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  -- collect_input captures + webhook responses, interpolated into
  -- downstream node configs as {{vars.x}}.
  vars JSONB NOT NULL DEFAULT '{}'::jsonb,
  reprompt_count INTEGER NOT NULL DEFAULT 0,
  trigger_event TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_advanced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  end_reason TEXT
);

-- Linchpin of concurrency safety: at most one active run per contact.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_flow_run_per_contact
  ON public.flow_runs (business_id, contact_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_flow_runs_active_advanced
  ON public.flow_runs (last_advanced_at)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_flow_runs_flow_started
  ON public.flow_runs (flow_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_flow_runs_business_started
  ON public.flow_runs (business_id, started_at DESC);

-- ---------------------------------------------------------------------
-- 4. flow_run_events
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flow_run_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_run_id UUID NOT NULL REFERENCES public.flow_runs(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'started',
    'node_entered',
    'message_sent',
    'reply_received',
    'waiting',
    'fallback_fired',
    'handoff',
    'timeout',
    'error',
    'completed'
  )),
  node_key TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flow_run_events_run_type
  ON public.flow_run_events (flow_run_id, event_type);

CREATE INDEX IF NOT EXISTS idx_flow_run_events_run_time
  ON public.flow_run_events (flow_run_id, created_at DESC);

-- ---------------------------------------------------------------------
-- 5. flow_pending_runs — the wait-step queue.
--
-- A `wait` node suspends the run and enqueues a row here; the cron
-- endpoint drains rows where run_at <= now(), claims them by flipping
-- status to 'running' (a cheap lock that stops overlapping cron
-- invocations double-processing), and resumes the run from
-- `resume_node_key`.
--
-- Service-role only: no authenticated policy is granted, mirroring
-- wacrm's automation_pending_executions.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flow_pending_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_run_id UUID NOT NULL REFERENCES public.flow_runs(id) ON DELETE CASCADE,
  flow_id UUID NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  resume_node_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed')),
  run_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flow_pending_due
  ON public.flow_pending_runs (run_at)
  WHERE status = 'pending';

-- ---------------------------------------------------------------------
-- 6. Atomic execution counter.
--
-- Read-modify-write from the app races: two webhooks starting runs on
-- the same flow both read N and both write N+1, losing a count.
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
-- 7. RLS
--
-- Viewers read; agents+ write flows and nodes. Runs and events are
-- read-only for members — every write goes through the service-role
-- runner, which keeps the surface tight.
-- ---------------------------------------------------------------------
ALTER TABLE public.flows            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_nodes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_runs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_run_events  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_pending_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read flows" ON public.flows;
CREATE POLICY "Members read flows" ON public.flows FOR SELECT TO authenticated
  USING (public.is_business_member(business_id, 'viewer'));

DROP POLICY IF EXISTS "Agents write flows" ON public.flows;
CREATE POLICY "Agents write flows" ON public.flows FOR ALL TO authenticated
  USING (public.is_business_member(business_id, 'agent'))
  WITH CHECK (public.is_business_member(business_id, 'agent'));

DROP POLICY IF EXISTS "Members read flow nodes" ON public.flow_nodes;
CREATE POLICY "Members read flow nodes" ON public.flow_nodes FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.flows f
    WHERE f.id = flow_nodes.flow_id
      AND public.is_business_member(f.business_id, 'viewer')
  ));

DROP POLICY IF EXISTS "Agents write flow nodes" ON public.flow_nodes;
CREATE POLICY "Agents write flow nodes" ON public.flow_nodes FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.flows f
    WHERE f.id = flow_nodes.flow_id
      AND public.is_business_member(f.business_id, 'agent')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.flows f
    WHERE f.id = flow_nodes.flow_id
      AND public.is_business_member(f.business_id, 'agent')
  ));

DROP POLICY IF EXISTS "Members read flow runs" ON public.flow_runs;
CREATE POLICY "Members read flow runs" ON public.flow_runs FOR SELECT TO authenticated
  USING (public.is_business_member(business_id, 'viewer'));

DROP POLICY IF EXISTS "Members read flow run events" ON public.flow_run_events;
CREATE POLICY "Members read flow run events" ON public.flow_run_events FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.flow_runs r
    WHERE r.id = flow_run_events.flow_run_id
      AND public.is_business_member(r.business_id, 'viewer')
  ));

-- flow_pending_runs: intentionally no authenticated policy.
