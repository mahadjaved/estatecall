-- =====================================================================
-- Automations suite  (ported from wacrm, adapted to business_id tenancy)
-- =====================================================================
-- Adds:
--   automations                     one rule per row: trigger + metadata
--   automation_steps                ordered actions, nestable under a
--                                   condition step's yes/no branch
--   automation_logs                 one row per run, with per-step results
--   automation_pending_executions   queue for runs parked on a `wait` step
--
-- Tenancy follows the rest of the platform: every row carries
-- business_id, and RLS checks ownership through public.businesses.
-- All engine writes go through the service-role key (the Meta webhook
-- has no user session), so the policies below only need to cover the
-- dashboard reading/managing its own rules.
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. automations
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  trigger_type TEXT NOT NULL,
  trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT false,
  -- When true, a run that sends a message suppresses the AI auto-reply for
  -- that inbound message, so the customer never gets two answers at once.
  stop_ai_reply BOOLEAN NOT NULL DEFAULT true,
  execution_count INTEGER NOT NULL DEFAULT 0,
  last_executed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.automations ADD COLUMN IF NOT EXISTS stop_ai_reply BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.automations ADD COLUMN IF NOT EXISTS description   TEXT;

CREATE INDEX IF NOT EXISTS idx_automations_business ON public.automations (business_id);
-- Hot path for the webhook: active automations for a fired trigger.
CREATE INDEX IF NOT EXISTS idx_automations_active_trigger
  ON public.automations (business_id, trigger_type)
  WHERE is_active;

DO $$ BEGIN
  ALTER TABLE public.automations
    ADD CONSTRAINT automations_trigger_type_check
    CHECK (trigger_type IN (
      'new_message_received',
      'first_inbound_message',
      'keyword_match',
      'new_contact_created',
      'conversation_assigned',
      'tag_added',
      'appointment_booked',
      'ai_handoff'
    ));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------
-- 2. automation_steps
-- ---------------------------------------------------------------------
-- position       — order within the parent scope (root, or one branch)
-- parent_step_id — NULL for root steps; the condition step's id otherwise
-- branch         — NULL for root steps; 'yes' | 'no' inside a condition
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automation_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id UUID NOT NULL REFERENCES public.automations(id) ON DELETE CASCADE,
  parent_step_id UUID REFERENCES public.automation_steps(id) ON DELETE CASCADE,
  branch TEXT CHECK (branch IN ('yes', 'no')),
  step_type TEXT NOT NULL,
  step_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_steps_automation
  ON public.automation_steps (automation_id, position);
CREATE INDEX IF NOT EXISTS idx_automation_steps_parent
  ON public.automation_steps (parent_step_id)
  WHERE parent_step_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 3. automation_logs
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id UUID NOT NULL REFERENCES public.automations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- Nullable so history survives contact deletion.
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  trigger_event TEXT NOT NULL,
  steps_executed JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'partial', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_logs_automation
  ON public.automation_logs (automation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_logs_business
  ON public.automation_logs (business_id, created_at DESC);

-- ---------------------------------------------------------------------
-- 4. automation_pending_executions  (the `wait` step queue)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automation_pending_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id UUID NOT NULL REFERENCES public.automations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  log_id UUID REFERENCES public.automation_logs(id) ON DELETE CASCADE,
  parent_step_id UUID REFERENCES public.automation_steps(id) ON DELETE SET NULL,
  branch TEXT CHECK (branch IN ('yes', 'no')),
  next_step_position INTEGER NOT NULL DEFAULT 0,
  context JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  run_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_pending_due
  ON public.automation_pending_executions (run_at)
  WHERE status = 'pending';

-- ---------------------------------------------------------------------
-- 5. Triggers + helpers
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_automations_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS automations_touch_updated_at ON public.automations;
CREATE TRIGGER automations_touch_updated_at
  BEFORE UPDATE ON public.automations
  FOR EACH ROW EXECUTE FUNCTION public.touch_automations_updated_at();

-- Atomic counter bump. A client-side read-modify-write races when the same
-- automation fires for two contacts at once — both read N, both write N+1.
-- SECURITY DEFINER with a pinned search_path so a hostile schema on the
-- caller's path cannot shadow `automations`.
CREATE OR REPLACE FUNCTION public.increment_automation_execution_count(p_automation_id UUID)
RETURNS void AS $$
  UPDATE public.automations
     SET execution_count = execution_count + 1,
         last_executed_at = now()
   WHERE id = p_automation_id;
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.increment_automation_execution_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_automation_execution_count(UUID) TO service_role;

-- ---------------------------------------------------------------------
-- 6. Notifications: allow the `notify_team` step to write a row
-- ---------------------------------------------------------------------
-- The notifications table constrains `type` to a fixed set; widen it so
-- automation alerts can live alongside ticket / appointment notices.
DO $$
DECLARE
  con_name TEXT;
BEGIN
  -- Drop every CHECK constraint that restricts `type`, whatever it was named
  -- by the migration that created it, then install the widened one.
  FOR con_name IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.notifications'::regclass
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', con_name);
  END LOOP;

  ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_type_check
    CHECK (type IN ('ticket', 'appointment', 'reschedule', 'automation', 'whatsapp'));
EXCEPTION
  WHEN undefined_table THEN NULL;
  WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------
-- 7. Row level security
-- ---------------------------------------------------------------------
ALTER TABLE public.automations                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_steps               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_logs                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_pending_executions  ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE tablename = 'automations' AND policyname = 'Owner manages own automations'
  ) THEN
    CREATE POLICY "Owner manages own automations" ON public.automations FOR ALL
      USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()))
      WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE tablename = 'automation_steps' AND policyname = 'Owner manages own automation steps'
  ) THEN
    CREATE POLICY "Owner manages own automation steps" ON public.automation_steps FOR ALL
      USING (
        EXISTS (
          SELECT 1 FROM public.automations a
            JOIN public.businesses b ON b.id = a.business_id
           WHERE a.id = automation_steps.automation_id AND b.user_id = auth.uid()
        )
      );
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE tablename = 'automation_logs' AND policyname = 'Owner views own automation logs'
  ) THEN
    CREATE POLICY "Owner views own automation logs" ON public.automation_logs FOR SELECT
      USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));
  END IF;
END $$;

-- automation_pending_executions is service-role only: no user policy, so
-- RLS denies every browser-side read/write by default.
