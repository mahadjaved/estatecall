BEGIN;

CREATE TABLE public.crm_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  intent text NOT NULL CHECK (intent IN ('buyer', 'seller')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  stage text NOT NULL DEFAULT 'inquiry',
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','paused','won','lost')),
  interest text NOT NULL DEFAULT 'unknown' CHECK (interest IN ('unknown','low','medium','high')),
  representation text NOT NULL DEFAULT 'unknown' CHECK (representation IN ('unknown','discussing','signed','declined')),
  pause_reason text,
  review_at timestamptz,
  review_timezone text,
  loss_reason text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, lead_id) REFERENCES public.leads(business_id, id) ON DELETE CASCADE,
  CHECK (stage IN ('inquiry','qualification','consultation','under_contract','closed')
    OR (intent='buyer' AND stage IN ('active_search','viewing','offer'))
    OR (intent='seller' AND stage IN ('property_assessment','listing_preparation','listed','offer_review'))),
  CHECK ((state IN ('won','lost')) = (stage='closed')),
  CHECK (state <> 'paused' OR nullif(trim(pause_reason),'') IS NOT NULL),
  CHECK (state <> 'lost' OR nullif(trim(loss_reason),'') IS NOT NULL),
  CHECK ((review_at IS NULL) = (review_timezone IS NULL))
);
CREATE INDEX crm_opportunities_client ON public.crm_opportunities (business_id, lead_id, updated_at DESC, id);
CREATE INDEX crm_opportunities_review ON public.crm_opportunities (business_id, owner_id, review_at) WHERE state='paused';

CREATE TABLE public.crm_requirements (
  business_id uuid NOT NULL,
  opportunity_id uuid PRIMARY KEY,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  budget_min numeric(14,2) CHECK (budget_min >= 0),
  budget_max numeric(14,2) CHECK (budget_max >= 0),
  bedrooms smallint CHECK (bedrooms BETWEEN 0 AND 100),
  move_date date,
  details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details)='object'),
  FOREIGN KEY (business_id,opportunity_id) REFERENCES public.crm_opportunities(business_id,id) ON DELETE CASCADE,
  CHECK (budget_min IS NULL OR budget_max IS NULL OR budget_min <= budget_max)
);

CREATE TABLE public.crm_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  opportunity_id uuid NOT NULL,
  assigned_to uuid NOT NULL REFERENCES auth.users(id),
  kind text NOT NULL CHECK (kind IN ('call','message','meeting','arrange_viewing','other')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  is_primary boolean NOT NULL DEFAULT false,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','in_progress','snoozed','completed','cancelled')),
  due_at timestamptz NOT NULL,
  timezone text NOT NULL,
  outcome text,
  notes text,
  finished_at timestamptz,
  finished_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id,opportunity_id) REFERENCES public.crm_opportunities(business_id,id) ON DELETE CASCADE,
  CHECK ((finished_at IS NOT NULL) = (state IN ('completed','cancelled')))
);
CREATE UNIQUE INDEX crm_one_primary_action ON public.crm_tasks (business_id,opportunity_id)
  WHERE is_primary AND state IN ('open','in_progress','snoozed');
CREATE INDEX crm_tasks_queue ON public.crm_tasks (business_id,assigned_to,due_at,id)
  WHERE state IN ('open','in_progress','snoozed');
CREATE INDEX crm_tasks_history ON public.crm_tasks (business_id,opportunity_id,created_at DESC,id);

CREATE TABLE public.crm_consent_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('whatsapp','phone','email')),
  purpose text NOT NULL CHECK (purpose IN ('service','marketing')),
  status text NOT NULL CHECK (status IN ('opted_in','opted_out')),
  evidence text NOT NULL CHECK (length(trim(evidence)) BETWEEN 1 AND 1000),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id,lead_id) REFERENCES public.leads(business_id,id) ON DELETE CASCADE
);
CREATE INDEX crm_consent_current ON public.crm_consent_events (business_id,lead_id,channel,purpose,id DESC);

CREATE TABLE public.crm_work_commands (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id,request_id)
);

ALTER TABLE public.crm_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_consent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_work_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_opportunities,public.crm_requirements,public.crm_tasks,public.crm_consent_events,public.crm_work_commands
  FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT, INSERT, UPDATE ON public.crm_opportunities,public.crm_requirements,public.crm_tasks,public.crm_work_commands TO service_role;
GRANT SELECT, INSERT ON public.crm_consent_events TO service_role;
GRANT USAGE ON SEQUENCE public.crm_consent_events_id_seq TO service_role;

-- The request role reaches these through the guarded CRM API. Keep the active
-- action invariant in the database so later booking integrations inherit it.
CREATE FUNCTION public.crm_assert_primary_action() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE agency uuid; opp uuid;
BEGIN
  IF TG_TABLE_NAME = 'crm_opportunities' THEN
    agency := NEW.business_id;
    opp := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    agency := OLD.business_id;
    opp := OLD.opportunity_id;
  ELSE
    agency := NEW.business_id;
    opp := NEW.opportunity_id;
    IF TG_OP='UPDATE' AND (OLD.business_id,OLD.opportunity_id) IS DISTINCT FROM (agency,opp) THEN
      RAISE EXCEPTION 'task_parent_immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.crm_opportunities WHERE business_id=agency AND id=opp AND state='active')
     AND NOT EXISTS (SELECT 1 FROM public.crm_tasks
       WHERE business_id=agency AND opportunity_id=opp AND is_primary AND state IN ('open','in_progress','snoozed')) THEN
    RAISE EXCEPTION 'primary_action_required' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER crm_opportunity_primary_required
  AFTER INSERT OR UPDATE ON public.crm_opportunities DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.crm_assert_primary_action();
CREATE CONSTRAINT TRIGGER crm_task_primary_required
  AFTER INSERT OR UPDATE OR DELETE ON public.crm_tasks DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.crm_assert_primary_action();

CREATE FUNCTION public.crm_client_work_access(p_business uuid,p_actor uuid,p_lead uuid,p_full boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.leads l JOIN public.businesses b ON b.id=l.business_id
   WHERE l.business_id=p_business AND l.id=p_lead AND (
     b.user_id=p_actor OR EXISTS (
       SELECT 1 FROM public.business_members m
       WHERE m.business_id=p_business AND m.user_id=p_actor AND m.is_active
         AND (m.role='owner' OR (
           (l.created_by=p_actor OR l.assigned_to=p_actor)
           AND (m.permissions->>'clients'='full' OR (NOT p_full AND m.permissions->>'clients'='view'))
         ))
     )
   )
 )
$$;

CREATE FUNCTION public.crm_add_task(p_op public.crm_opportunities, p_task jsonb, p_primary boolean)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE result uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_task->>'timezone') THEN
    RAISE EXCEPTION 'invalid_timezone' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.crm_tasks (business_id,opportunity_id,assigned_to,kind,title,is_primary,due_at,timezone)
    VALUES (p_op.business_id,p_op.id,p_op.owner_id,p_task->>'kind',trim(p_task->>'title'),
      p_primary,(p_task->>'dueAt')::timestamptz,p_task->>'timezone') RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.crm_work_command(
  p_business uuid,p_actor uuid,p_lead uuid,p_request uuid,p_command text,p_values jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  op public.crm_opportunities;
  task public.crm_tasks;
  command public.crm_work_commands;
  fingerprint text;
  outcome jsonb;
  actor_owner boolean;
  selected_owner uuid;
  op_id uuid;
  task_id uuid;
  activity text;
  task_command boolean := p_command IN ('task_start','task_defer','task_complete','task_cancel');
BEGIN
  IF NOT public.crm_client_work_access(p_business,p_actor,p_lead,true) THEN
    RAISE EXCEPTION 'client_unavailable' USING ERRCODE='P0002';
  END IF;
  actor_owner := EXISTS (SELECT 1 FROM public.businesses WHERE id=p_business AND user_id=p_actor)
    OR EXISTS (SELECT 1 FROM public.business_members WHERE business_id=p_business AND user_id=p_actor AND role='owner' AND is_active);
  fingerprint := md5(p_lead::text || ':' || p_command || ':' || p_values::text);
  INSERT INTO public.crm_work_commands (business_id,request_id,actor_id,fingerprint)
    VALUES (p_business,p_request,p_actor,fingerprint)
    ON CONFLICT (business_id,request_id) DO NOTHING;
  SELECT * INTO STRICT command FROM public.crm_work_commands WHERE business_id=p_business AND request_id=p_request FOR UPDATE;
  IF command.actor_id <> p_actor OR command.fingerprint <> fingerprint THEN
    RAISE EXCEPTION 'request_mismatch' USING ERRCODE='P0001';
  END IF;
  IF command.result IS NOT NULL THEN RETURN command.result; END IF;

  IF p_command='consent' THEN
    -- Serialize append order for a client's consent history.
    PERFORM 1 FROM public.leads WHERE business_id=p_business AND id=p_lead FOR UPDATE;
    INSERT INTO public.crm_consent_events (business_id,lead_id,channel,purpose,status,evidence,actor_id)
      VALUES (p_business,p_lead,p_values->>'channel',p_values->>'purpose',p_values->>'status',trim(p_values->>'evidence'),p_actor);
    INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind)
      VALUES (p_business,p_lead,p_actor,'work:'||p_request,'consent_recorded');
    outcome := jsonb_build_object('saved',true);
    UPDATE public.crm_work_commands SET result=outcome WHERE business_id=p_business AND request_id=p_request;
    RETURN outcome;
  END IF;

  IF p_command='create' THEN
    selected_owner := coalesce((p_values->>'ownerId')::uuid,p_actor);
  ELSE
    IF task_command THEN
      SELECT opportunity_id INTO op_id FROM public.crm_tasks
        WHERE business_id=p_business AND id=(p_values->>'taskId')::uuid;
    ELSE
      op_id := (p_values->>'opportunityId')::uuid;
    END IF;
    SELECT * INTO op FROM public.crm_opportunities
      WHERE business_id=p_business AND lead_id=p_lead AND id=op_id FOR UPDATE;
    IF op.id IS NULL OR (NOT actor_owner AND op.owner_id<>p_actor) THEN
      RAISE EXCEPTION 'opportunity_unavailable' USING ERRCODE='P0002';
    END IF;
    IF task_command THEN
      SELECT * INTO STRICT task FROM public.crm_tasks
        WHERE business_id=p_business AND id=(p_values->>'taskId')::uuid AND opportunity_id=op.id FOR UPDATE;
      IF task.version IS DISTINCT FROM (p_values->>'version')::integer THEN
        RAISE EXCEPTION 'stale_work' USING ERRCODE='P0001';
      END IF;
    ELSIF op.version IS DISTINCT FROM (p_values->>'version')::integer THEN
      RAISE EXCEPTION 'stale_work' USING ERRCODE='P0001';
    END IF;
    IF p_command='reassign' THEN selected_owner := (p_values->>'ownerId')::uuid; END IF;
  END IF;

  IF p_command IN ('create','reassign') AND (
    selected_owner IS NULL OR (selected_owner<>p_actor AND NOT actor_owner)
    OR NOT public.crm_client_work_access(p_business,selected_owner,p_lead,true)
  ) THEN RAISE EXCEPTION 'ineligible_owner' USING ERRCODE='22023'; END IF;
  IF p_command IN ('task_add','task_start','task_defer','task_complete','task_cancel')
     AND (op.state <> 'active' OR (task_command AND task.state NOT IN ('open','in_progress','snoozed'))) THEN
    RAISE EXCEPTION 'action_unavailable' USING ERRCODE='P0001';
  END IF;

  CASE p_command
  WHEN 'create' THEN
    INSERT INTO public.crm_opportunities (business_id,lead_id,owner_id,intent,title,stage,interest,representation)
      VALUES (p_business,p_lead,selected_owner,p_values->>'intent',trim(p_values->>'title'),
        coalesce(p_values->>'stage','inquiry'),coalesce(p_values->>'interest','unknown'),coalesce(p_values->>'representation','unknown'))
      RETURNING * INTO op;
    task_id := public.crm_add_task(op,p_values->'nextAction',true);
    activity := 'opportunity_created';
  WHEN 'update' THEN
    IF op.state NOT IN ('active','paused') THEN RAISE EXCEPTION 'action_unavailable' USING ERRCODE='P0001'; END IF;
    UPDATE public.crm_opportunities SET title=coalesce(trim(p_values->>'title'),title),stage=coalesce(p_values->>'stage',stage),
      interest=coalesce(p_values->>'interest',interest),representation=coalesce(p_values->>'representation',representation),
      version=version+1,updated_at=now() WHERE id=op.id RETURNING * INTO op;
    activity := 'opportunity_updated';
  WHEN 'reassign' THEN
    IF op.state NOT IN ('active','paused') THEN RAISE EXCEPTION 'action_unavailable' USING ERRCODE='P0001'; END IF;
    UPDATE public.crm_opportunities SET owner_id=selected_owner,version=version+1,updated_at=now()
      WHERE id=op.id RETURNING * INTO op;
    UPDATE public.crm_tasks SET assigned_to=selected_owner,version=version+1
      WHERE business_id=p_business AND opportunity_id=op.id AND state IN ('open','in_progress','snoozed');
    activity := 'opportunity_reassigned';
  WHEN 'pause' THEN
    IF op.state NOT IN ('active','paused') THEN RAISE EXCEPTION 'action_unavailable' USING ERRCODE='P0001'; END IF;
    IF p_values->>'reviewAt' IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_values->>'timezone'
    ) THEN RAISE EXCEPTION 'invalid_timezone' USING ERRCODE='22023'; END IF;
    UPDATE public.crm_opportunities SET state='paused',pause_reason=trim(p_values->>'reason'),
      review_at=(p_values->>'reviewAt')::timestamptz,review_timezone=p_values->>'timezone',version=version+1,updated_at=now()
      WHERE id=op.id RETURNING * INTO op;
    activity := 'opportunity_paused';
  WHEN 'close' THEN
    IF op.state NOT IN ('active','paused') THEN RAISE EXCEPTION 'action_unavailable' USING ERRCODE='P0001'; END IF;
    UPDATE public.crm_opportunities SET state=p_values->>'state',stage='closed',pause_reason=NULL,review_at=NULL,review_timezone=NULL,
      loss_reason=CASE WHEN p_values->>'state'='lost' THEN trim(p_values->>'reason') END,version=version+1,updated_at=now()
      WHERE id=op.id RETURNING * INTO op;
    UPDATE public.crm_tasks SET state='cancelled',finished_at=now(),finished_by=p_actor,version=version+1
      WHERE business_id=p_business AND opportunity_id=op.id AND state IN ('open','in_progress','snoozed');
    activity := 'opportunity_closed';
  WHEN 'reopen' THEN
    IF op.state='active' OR NOT public.crm_client_work_access(p_business,op.owner_id,p_lead,true) THEN
      RAISE EXCEPTION 'action_unavailable' USING ERRCODE='P0001';
    END IF;
    UPDATE public.crm_tasks SET state='cancelled',finished_at=now(),finished_by=p_actor,version=version+1
      WHERE business_id=p_business AND opportunity_id=op.id AND is_primary AND state IN ('open','in_progress','snoozed');
    UPDATE public.crm_opportunities SET state='active',stage=coalesce(p_values->>'stage',CASE WHEN stage='closed' THEN 'qualification' ELSE stage END),
      pause_reason=NULL,review_at=NULL,review_timezone=NULL,loss_reason=NULL,version=version+1,updated_at=now()
      WHERE id=op.id RETURNING * INTO op;
    task_id := public.crm_add_task(op,p_values->'nextAction',true);
    activity := 'opportunity_reopened';
  WHEN 'task_add' THEN
    task_id := public.crm_add_task(op,p_values->'task',false);
    activity := 'task_added';
  WHEN 'task_start' THEN
    UPDATE public.crm_tasks SET state='in_progress',version=version+1 WHERE id=task.id;
    task_id := task.id;
    activity := 'task_started';
  WHEN 'task_defer' THEN
    IF (p_values->>'dueAt')::timestamptz <= now() OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_values->>'timezone'
    ) THEN RAISE EXCEPTION 'invalid_defer_time' USING ERRCODE='22023'; END IF;
    UPDATE public.crm_tasks SET state='snoozed',due_at=(p_values->>'dueAt')::timestamptz,
      timezone=p_values->>'timezone',version=version+1 WHERE id=task.id;
    task_id := task.id;
    activity := 'task_deferred';
  WHEN 'task_complete', 'task_cancel' THEN
    IF p_command='task_complete' AND task.kind='call'
      AND coalesce(p_values->>'outcome','') NOT IN ('contacted','left_voicemail','no_answer') THEN
      RAISE EXCEPTION 'call_outcome_required' USING ERRCODE='22023';
    END IF;
    IF task.is_primary AND NOT (p_values ? 'nextAction') THEN
      RAISE EXCEPTION 'primary_action_required' USING ERRCODE='23514';
    END IF;
    UPDATE public.crm_tasks SET state=CASE WHEN p_command='task_complete' THEN 'completed' ELSE 'cancelled' END,
      finished_at=now(),finished_by=p_actor,outcome=p_values->>'outcome',notes=p_values->>'notes',version=version+1
      WHERE id=task.id;
    task_id := task.id;
    IF task.is_primary THEN PERFORM public.crm_add_task(op,p_values->'nextAction',true); END IF;
    IF p_command='task_complete' AND p_values->>'stage' IS NOT NULL THEN
      UPDATE public.crm_opportunities SET stage=p_values->>'stage',version=version+1,updated_at=now()
        WHERE id=op.id RETURNING * INTO op;
    END IF;
    activity := CASE WHEN p_command='task_cancel' THEN 'task_cancelled'
      WHEN task.kind='call' THEN 'call_logged' ELSE 'task_completed' END;
  ELSE
    RAISE EXCEPTION 'invalid_command' USING ERRCODE='22023';
  END CASE;

  IF p_command IN ('create','update') AND p_values ? 'requirements' THEN
    INSERT INTO public.crm_requirements (business_id,opportunity_id,currency,budget_min,budget_max,bedrooms,move_date,details)
      VALUES (p_business,op.id,p_values->'requirements'->>'currency',(p_values->'requirements'->>'budgetMin')::numeric,
        (p_values->'requirements'->>'budgetMax')::numeric,(p_values->'requirements'->>'bedrooms')::smallint,
        (p_values->'requirements'->>'moveDate')::date,coalesce(p_values->'requirements'->'details','{}'))
      ON CONFLICT (opportunity_id) DO UPDATE SET currency=EXCLUDED.currency,budget_min=EXCLUDED.budget_min,
        budget_max=EXCLUDED.budget_max,bedrooms=EXCLUDED.bedrooms,move_date=EXCLUDED.move_date,details=EXCLUDED.details;
  END IF;
  INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind,detail)
    VALUES (p_business,p_lead,p_actor,'work:'||p_request,activity,op.title);
  outcome := jsonb_build_object('opportunityId',op.id,'taskId',task_id);
  UPDATE public.crm_work_commands SET result=outcome WHERE business_id=p_business AND request_id=p_request;
  RETURN outcome;
END $$;

CREATE FUNCTION public.crm_current_consent(p_business uuid,p_lead uuid,p_channel text DEFAULT NULL)
RETURNS TABLE (channel text,purpose text,status text,evidence text,recorded_at timestamptz)
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT DISTINCT ON (c.channel,c.purpose) c.channel,c.purpose,c.status,c.evidence,c.recorded_at
    FROM public.crm_consent_events c
    WHERE c.business_id=p_business AND c.lead_id=p_lead AND (p_channel IS NULL OR c.channel=p_channel)
    ORDER BY c.channel,c.purpose,c.id DESC
$$;

-- Keep all callable mutation and access functions server-only.
REVOKE EXECUTE ON FUNCTION public.crm_assert_primary_action(),
  public.crm_client_work_access(uuid,uuid,uuid,boolean),public.crm_add_task(public.crm_opportunities,jsonb,boolean),
  public.crm_work_command(uuid,uuid,uuid,uuid,text,jsonb), public.crm_current_consent(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_assert_primary_action(),
  public.crm_client_work_access(uuid,uuid,uuid,boolean),public.crm_add_task(public.crm_opportunities,jsonb,boolean),
  public.crm_work_command(uuid,uuid,uuid,uuid,text,jsonb), public.crm_current_consent(uuid,uuid,text) TO service_role;

COMMIT;
