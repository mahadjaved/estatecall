-- =====================================================================
-- Flows + team account access (adapted from wacrm for EstateCall)
-- =====================================================================
-- Adds:
--   * WhatsApp-style conversational flow builder tables
--   * team members and invitation links per business
--   * membership-aware RLS helpers/policies so invited users can work in
--     the same dashboard instead of a single owner account doing it all.
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- Shared updated_at helper
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- Team membership
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'agent' CHECK (role IN ('owner', 'admin', 'agent', 'viewer')),
  invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_business_members_business ON public.business_members (business_id);
CREATE INDEX IF NOT EXISTS idx_business_members_user ON public.business_members (user_id);

CREATE TABLE IF NOT EXISTS public.business_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'agent' CHECK (role IN ('admin', 'agent', 'viewer')),
  label TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_business_invitations_business_pending
  ON public.business_invitations (business_id, expires_at)
  WHERE accepted_at IS NULL;

ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_invitations ENABLE ROW LEVEL SECURITY;

-- Backfill owner memberships for existing businesses.
INSERT INTO public.business_members (business_id, user_id, role)
SELECT b.id, b.user_id, 'owner'
FROM public.businesses b
WHERE b.user_id IS NOT NULL
ON CONFLICT (business_id, user_id) DO UPDATE
SET role = CASE WHEN public.business_members.role = 'owner' THEN 'owner' ELSE EXCLUDED.role END;

CREATE OR REPLACE FUNCTION public.ensure_business_owner_member()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.business_members (business_id, user_id, role)
  VALUES (NEW.id, NEW.user_id, 'owner')
  ON CONFLICT (business_id, user_id) DO UPDATE SET role = 'owner';
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS businesses_ensure_owner_member ON public.businesses;
CREATE TRIGGER businesses_ensure_owner_member
  AFTER INSERT OR UPDATE OF user_id ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.ensure_business_owner_member();

CREATE OR REPLACE FUNCTION public.business_role_rank(role_text TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE role_text
    WHEN 'owner' THEN 4
    WHEN 'admin' THEN 3
    WHEN 'agent' THEN 2
    WHEN 'viewer' THEN 1
    ELSE 0
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_business_member(target_business_id UUID, min_role TEXT DEFAULT 'viewer')
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_members bm
    WHERE bm.business_id = target_business_id
      AND bm.user_id = auth.uid()
      AND public.business_role_rank(bm.role) >= public.business_role_rank(min_role)
  ) OR EXISTS (
    SELECT 1
    FROM public.businesses b
    WHERE b.id = target_business_id
      AND b.user_id = auth.uid()
      AND public.business_role_rank('owner') >= public.business_role_rank(min_role)
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_business_member(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_business()
RETURNS TABLE (id UUID, name TEXT, slug TEXT, role TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id, b.name, b.slug, 'owner'::TEXT AS role
  FROM public.businesses b
  WHERE b.user_id = auth.uid()
  ORDER BY b.created_at ASC
  LIMIT 1
$$;

-- The function above returns owner first. If no owner business exists,
-- invited members are fetched by the API/client helper with a direct query.
GRANT EXECUTE ON FUNCTION public.get_my_business() TO authenticated, service_role;

DROP POLICY IF EXISTS "Business members can read roster" ON public.business_members;
CREATE POLICY "Business members can read roster" ON public.business_members FOR SELECT TO authenticated
  USING (public.is_business_member(business_id, 'viewer'));

DROP POLICY IF EXISTS "Admins manage business members" ON public.business_members;
CREATE POLICY "Admins manage business members" ON public.business_members FOR ALL TO authenticated
  USING (public.is_business_member(business_id, 'admin'))
  WITH CHECK (public.is_business_member(business_id, 'admin'));

DROP POLICY IF EXISTS "Admins manage business invitations" ON public.business_invitations;
CREATE POLICY "Admins manage business invitations" ON public.business_invitations FOR ALL TO authenticated
  USING (public.is_business_member(business_id, 'admin'))
  WITH CHECK (public.is_business_member(business_id, 'admin'));

-- Upgrade core tenant RLS policies to include business_members.  We keep
-- names broad and drop any older owner-only policies this project used.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'businesses','agents','appointments','leads','listings','notifications',
    'tickets','websites','chat_logs','whatsapp_config','contacts','messages',
    'ai_configs','ai_knowledge_documents','ai_knowledge_chunks','ai_usage_log'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Team members manage ' || t, t);
      IF t = 'businesses' THEN
        EXECUTE format($f$
          CREATE POLICY %I ON public.%I FOR ALL TO authenticated
            USING (public.is_business_member(id, 'viewer'))
            WITH CHECK (user_id = auth.uid() OR public.is_business_member(id, 'admin'))
        $f$, 'Team members manage ' || t, t);
      ELSE
        EXECUTE format($f$
          CREATE POLICY %I ON public.%I FOR ALL TO authenticated
            USING (public.is_business_member(business_id, 'viewer'))
            WITH CHECK (public.is_business_member(business_id, 'agent'))
        $f$, 'Team members manage ' || t, t);
      END IF;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- Flows
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  trigger_type TEXT NOT NULL DEFAULT 'keyword' CHECK (trigger_type IN ('keyword', 'first_inbound_message', 'manual')),
  trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  entry_node_id TEXT,
  fallback_policy JSONB NOT NULL DEFAULT '{"on_unknown_reply":"reprompt","max_reprompts":2,"on_timeout_hours":24,"on_exhaust":"handoff"}'::jsonb,
  execution_count INTEGER NOT NULL DEFAULT 0,
  last_executed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flows_business_created ON public.flows (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_flows_active_trigger ON public.flows (business_id, trigger_type) WHERE status = 'active';

DROP TRIGGER IF EXISTS flows_set_updated_at ON public.flows;
CREATE TRIGGER flows_set_updated_at BEFORE UPDATE ON public.flows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.flow_nodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  node_key TEXT NOT NULL,
  node_type TEXT NOT NULL CHECK (node_type IN (
    'start','send_message','send_buttons','send_list','send_media',
    'collect_input','condition','set_tag','handoff','end'
  )),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  position_x INTEGER NOT NULL DEFAULT 0,
  position_y INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (flow_id, node_key)
);

CREATE INDEX IF NOT EXISTS idx_flow_nodes_flow ON public.flow_nodes (flow_id);

CREATE TABLE IF NOT EXISTS public.flow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','handed_off','timed_out','paused_by_agent','failed')),
  current_node_key TEXT,
  vars JSONB NOT NULL DEFAULT '{}'::jsonb,
  reprompt_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_advanced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  end_reason TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_one_active_run_per_contact
  ON public.flow_runs (business_id, contact_id)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_flow_runs_flow_started ON public.flow_runs (flow_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.flow_run_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_run_id UUID NOT NULL REFERENCES public.flow_runs(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('started','node_entered','message_sent','reply_received','fallback_fired','handoff','timeout','error','completed')),
  node_key TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flow_run_events_run_time ON public.flow_run_events (flow_run_id, created_at DESC);

ALTER TABLE public.flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flow_run_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Team manages flows" ON public.flows;
CREATE POLICY "Team manages flows" ON public.flows FOR ALL TO authenticated
  USING (public.is_business_member(business_id, 'viewer'))
  WITH CHECK (public.is_business_member(business_id, 'agent'));

DROP POLICY IF EXISTS "Team manages flow nodes" ON public.flow_nodes;
CREATE POLICY "Team manages flow nodes" ON public.flow_nodes FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.flows f WHERE f.id = flow_nodes.flow_id AND public.is_business_member(f.business_id, 'viewer')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.flows f WHERE f.id = flow_nodes.flow_id AND public.is_business_member(f.business_id, 'agent')));

DROP POLICY IF EXISTS "Team reads flow runs" ON public.flow_runs;
CREATE POLICY "Team reads flow runs" ON public.flow_runs FOR SELECT TO authenticated
  USING (public.is_business_member(business_id, 'viewer'));

DROP POLICY IF EXISTS "Team reads flow events" ON public.flow_run_events;
CREATE POLICY "Team reads flow events" ON public.flow_run_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.flow_runs r WHERE r.id = flow_run_events.flow_run_id AND public.is_business_member(r.business_id, 'viewer')));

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
GRANT EXECUTE ON FUNCTION public.increment_flow_execution_count(UUID) TO service_role;
