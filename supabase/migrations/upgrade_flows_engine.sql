-- =====================================================================
-- Flows engine upgrade
-- =====================================================================
-- Adds what the rebuilt runner needs on top of add_flows_and_team.sql:
--   * `delay` node type (timed waits resumed by the cron sweep)
--   * `flow_runs.resume_at` so the sweep can find due runs cheaply
--   * contact tagging tables used by the set_tag / condition nodes
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Allow the new `delay` node type
-- ---------------------------------------------------------------------
DO $$
BEGIN
  ALTER TABLE public.flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
  ALTER TABLE public.flow_nodes ADD CONSTRAINT flow_nodes_node_type_check
    CHECK (node_type IN (
      'start','send_message','send_buttons','send_list','send_media',
      'collect_input','condition','set_tag','delay','handoff','end'
    ));
END $$;

-- ---------------------------------------------------------------------
-- 2. Delay support on runs
-- ---------------------------------------------------------------------
ALTER TABLE public.flow_runs ADD COLUMN IF NOT EXISTS resume_at TIMESTAMPTZ;

-- Partial index: the sweep only ever asks for active runs with a timer set.
CREATE INDEX IF NOT EXISTS idx_flow_runs_resume_due
  ON public.flow_runs (resume_at)
  WHERE status = 'active' AND resume_at IS NOT NULL;

-- The sweep also scans active runs by staleness for timeout handling.
CREATE INDEX IF NOT EXISTS idx_flow_runs_active_last_advanced
  ON public.flow_runs (last_advanced_at)
  WHERE status = 'active';

-- Lets the idempotency check filter events by Meta message id.
CREATE INDEX IF NOT EXISTS idx_flow_run_events_meta_message
  ON public.flow_run_events ((payload->>'meta_message_id'))
  WHERE event_type = 'reply_received';

-- ---------------------------------------------------------------------
-- 3. Contact tags (used by set_tag nodes and tag conditions)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#00a884',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE INDEX IF NOT EXISTS idx_tags_business ON public.tags (business_id);

CREATE TABLE IF NOT EXISTS public.contact_tags (
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (contact_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_tags_tag ON public.contact_tags (tag_id);

ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Team manages tags" ON public.tags;
CREATE POLICY "Team manages tags" ON public.tags FOR ALL TO authenticated
  USING (public.is_business_member(business_id, 'viewer'))
  WITH CHECK (public.is_business_member(business_id, 'agent'));

DROP POLICY IF EXISTS "Team manages contact tags" ON public.contact_tags;
CREATE POLICY "Team manages contact tags" ON public.contact_tags FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.contacts c
    WHERE c.id = contact_tags.contact_id AND public.is_business_member(c.business_id, 'viewer')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.contacts c
    WHERE c.id = contact_tags.contact_id AND public.is_business_member(c.business_id, 'agent')
  ));

-- ---------------------------------------------------------------------
-- 4. Execution counter used by the runner (may already exist)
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

REVOKE ALL ON FUNCTION public.increment_flow_execution_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_flow_execution_count(UUID) TO service_role, authenticated;
