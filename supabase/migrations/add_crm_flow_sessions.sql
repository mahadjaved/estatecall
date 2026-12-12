BEGIN;

-- Fail closed if there is no current membership. Owners retain the existing
-- business owner fallback for legacy deployments.
CREATE FUNCTION public.crm_flow_permissions(p_business uuid,p_user uuid)
RETURNS TABLE (is_owner boolean, grants jsonb) LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT b.user_id=p_user OR coalesce(m.role='owner',false), coalesce(m.permissions,'{}')
  FROM public.businesses b LEFT JOIN public.business_members m
    ON m.business_id=b.id AND m.user_id=p_user AND m.is_active
  WHERE b.id=p_business AND (b.user_id=p_user OR m.user_id IS NOT NULL)
$$;

CREATE TABLE public.crm_work_pins (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  PRIMARY KEY (business_id,user_id,item_key)
);
ALTER TABLE public.crm_work_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_work_pins FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,DELETE ON public.crm_work_pins TO service_role;

CREATE FUNCTION public.crm_work_queue(p_business uuid,p_user uuid,p_day_start timestamptz,p_day_end timestamptz)
RETURNS TABLE (
  item_key text, kind text, title text, context text, reason text, priority integer, work_at timestamptz,
  client_id uuid, contact_id uuid, opportunity_id uuid, task_id uuid, task_version integer,
  is_primary boolean, task_kind text, appointment_id uuid, can_edit boolean, schedule_only boolean, pinned boolean
) LANGUAGE sql STABLE SET search_path='' AS $$
  WITH access AS (SELECT a.* FROM public.crm_flow_permissions(p_business,p_user) a
    WHERE a.is_owner OR a.grants->>'overview' IN ('view','full')),
  waiting_chats AS (
    SELECT c.*,a.is_owner OR a.grants->>'whatsapp'='full' AS editable
    FROM public.contacts c CROSS JOIN access a
    WHERE c.business_id=p_business AND (a.is_owner OR (a.grants->>'whatsapp' IN ('view','full') AND c.assigned_to=p_user))
      AND c.status<>'closed'
  ),
  visible_viewings AS (
    SELECT v.*, (a.is_owner OR a.grants->>'viewings'='full' OR a.grants->>'schedule'='full') AS editable,
      NOT (a.is_owner OR coalesce(a.grants->>'viewings' IN ('view','full'),false)) AS only_schedule
    FROM public.appointments v CROSS JOIN access a WHERE v.business_id=p_business
      AND (a.is_owner OR ((a.grants->>'viewings' IN ('view','full') OR a.grants->>'schedule' IN ('view','full'))
        AND (v.assigned_to=p_user OR v.created_by=p_user OR v.assigned_to IS NULL OR v.created_by IS NULL)))
      AND v.status IN ('scheduled','confirmed','pending')
  ),
  latest_inquiries AS (
    SELECT DISTINCT ON (l.id) l.id,l.name,i.created_at,i.source,
      (a.is_owner OR a.grants->>'clients'='full') AS editable
    FROM public.crm_inquiries i JOIN public.leads l ON l.id=i.lead_id AND l.business_id=i.business_id CROSS JOIN access a
    WHERE i.business_id=p_business AND i.source IN ('website','website_voice') AND i.contact_id IS NULL
      AND i.external_event_id NOT LIKE 'profile:%' AND l.status='new'
      AND (a.is_owner OR (a.grants->>'clients' IN ('view','full') AND (l.created_by=p_user OR l.assigned_to=p_user)))
    ORDER BY l.id,i.created_at DESC,i.id DESC
  ), candidates AS (
    SELECT 'task:'||t.id AS item_key,'task'::text AS kind,t.title,l.name AS context,
      CASE WHEN t.due_at<=now() THEN 'Follow-up is due' ELSE 'Follow-up due today' END AS reason,
      CASE WHEN t.due_at<=now() THEN 2 ELSE 4 END AS priority,t.due_at AS work_at,
      l.id AS client_id,NULL::uuid AS contact_id,o.id AS opportunity_id,t.id AS task_id,t.version AS task_version,
      t.is_primary,t.kind AS task_kind,NULL::uuid AS appointment_id,(a.is_owner OR a.grants->>'clients'='full') AS can_edit,
      false AS schedule_only
    FROM public.crm_tasks t JOIN public.crm_opportunities o ON o.business_id=t.business_id AND o.id=t.opportunity_id
      JOIN public.leads l ON l.business_id=o.business_id AND l.id=o.lead_id CROSS JOIN access a
    WHERE t.business_id=p_business AND o.state='active'
      AND (t.state IN ('open','in_progress') OR (t.state='snoozed' AND t.due_at<=now())) AND t.due_at<p_day_end
      AND (a.is_owner OR (a.grants->>'clients' IN ('view','full') AND t.assigned_to=p_user AND o.owner_id=p_user
        AND (l.created_by=p_user OR l.assigned_to=p_user)))
    UNION ALL SELECT 'review:'||o.id,'review',o.title,l.name,'Paused opportunity is due for review',3,o.review_at,
      l.id,NULL,o.id,NULL,NULL,false,NULL,NULL,(a.is_owner OR a.grants->>'clients'='full'),false
    FROM public.crm_opportunities o JOIN public.leads l ON l.id=o.lead_id AND l.business_id=o.business_id CROSS JOIN access a
    WHERE o.business_id=p_business AND o.state='paused' AND o.review_at<=now()
      AND (a.is_owner OR (a.grants->>'clients' IN ('view','full') AND o.owner_id=p_user AND (l.created_by=p_user OR l.assigned_to=p_user)))
    UNION ALL SELECT 'inquiry:'||i.id,'inquiry','Review new inquiry',i.name,'New '||replace(i.source,'_',' ')||' inquiry',3,i.created_at,
      i.id,NULL,NULL,NULL,NULL,false,NULL,NULL,i.editable,false FROM latest_inquiries i
    UNION ALL SELECT 'reply:'||c.id,'reply',coalesce(nullif(c.name,''), c.phone_number,c.wa_user_id,'WhatsApp contact'),NULL,
      CASE WHEN c.assigned_to IS NULL THEN 'Unassigned conversation awaiting a human reply' ELSE 'Conversation awaiting your reply' END,
      2,c.last_inbound_at,c.lead_id,c.id,NULL,NULL,NULL,false,NULL,NULL,c.editable,false
    FROM waiting_chats c
    WHERE c.last_inbound_at IS NOT NULL AND (c.assigned_to IS NOT NULL OR c.bot_status='paused' OR c.unread_count>0)
      AND NOT EXISTS (SELECT 1 FROM public.messages m WHERE m.business_id=p_business AND m.contact_id=c.id
        AND m.sender='agent' AND m.status IN ('sent','delivered','read') AND m.timestamp>=c.last_inbound_at)
    UNION ALL SELECT 'send:'||c.id,'send',coalesce(nullif(c.name,''),c.phone_number,c.wa_user_id,'WhatsApp contact'),NULL,
      CASE WHEN sent.http_status=409 OR sent.http_status IS NULL THEN 'Verify uncertain WhatsApp delivery' ELSE 'Latest WhatsApp send failed' END,
      1,sent.created_at,c.lead_id,c.id,NULL,NULL,NULL,false,NULL,NULL,c.editable,false
    FROM waiting_chats c JOIN LATERAL (
      SELECT s.http_status,s.created_at FROM public.whatsapp_send_attempts s
      WHERE s.business_id=p_business AND s.contact_id=c.id AND (s.user_id=p_user OR EXISTS (SELECT 1 FROM access a WHERE a.is_owner))
      ORDER BY s.created_at DESC,s.request_id DESC LIMIT 1
    ) sent ON sent.http_status IN (409,502) OR (sent.http_status IS NULL AND sent.created_at<now()-interval '30 seconds')
    WHERE sent.created_at>=coalesce(c.last_inbound_at,'-infinity') AND NOT EXISTS (
      SELECT 1 FROM public.messages m WHERE m.business_id=p_business AND m.contact_id=c.id
        AND m.sender='agent' AND m.status IN ('sent','delivered','read') AND m.timestamp>=sent.created_at)
    UNION ALL SELECT 'viewing:'||v.id,'viewing',v.lead_name,
      CASE WHEN v.booking_kind='showing' THEN 'Property viewing' ELSE 'Client consultation' END,
      CASE WHEN v.status='pending' THEN 'Viewing request needs approval'
           WHEN v.ends_at<now() THEN 'Viewing outcome is due'
           WHEN v.scheduled_at<=now()+interval '2 hours' THEN 'Viewing starts soon'
           ELSE 'Viewing scheduled today' END,
      CASE WHEN v.status='pending' OR v.ends_at<now() OR v.scheduled_at<=now()+interval '2 hours' THEN 1 ELSE 3 END,
      v.scheduled_at,v.lead_id,NULL,v.booking_opportunity_id,NULL,NULL,false,NULL,v.id,v.editable,v.only_schedule
    FROM visible_viewings v WHERE (v.status='pending' OR v.scheduled_at<p_day_end)
      AND (v.only_schedule OR NOT EXISTS (SELECT 1 FROM public.reschedule_requests r WHERE r.appointment_id=v.id AND r.status='pending'))
    UNION ALL SELECT 'reschedule:'||r.id,'reschedule',v.lead_name,NULL,'Reschedule request needs a decision',
      1,r.new_scheduled_at,v.lead_id,NULL,v.booking_opportunity_id,NULL,NULL,false,NULL,v.id,v.editable,v.only_schedule
    FROM public.reschedule_requests r JOIN visible_viewings v ON v.id=r.appointment_id WHERE r.status='pending' AND NOT v.only_schedule
  )
  -- Failed delivery takes precedence over reply work for the same thread.
  SELECT q.*,p.item_key IS NOT NULL AS pinned FROM candidates q
    LEFT JOIN public.crm_work_pins p ON p.business_id=p_business AND p.user_id=p_user AND p.item_key=q.item_key
  WHERE q.kind<>'reply' OR NOT EXISTS (
    SELECT 1 FROM candidates failure WHERE failure.kind='send' AND failure.contact_id=q.contact_id)
  ORDER BY pinned DESC,q.priority,q.work_at,q.item_key
$$;

CREATE FUNCTION public.crm_set_work_pin(p_business uuid,p_user uuid,p_start timestamptz,p_end timestamptz,p_key text,p_pinned boolean)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF p_pinned THEN
    IF NOT EXISTS (SELECT 1 FROM public.crm_work_queue(p_business,p_user,p_start,p_end) q WHERE q.item_key=p_key) THEN
      RAISE EXCEPTION 'work_unavailable' USING ERRCODE='P0002';
    END IF;
    INSERT INTO public.crm_work_pins(business_id,user_id,item_key) VALUES(p_business,p_user,p_key) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.crm_work_pins WHERE business_id=p_business AND user_id=p_user AND item_key=p_key;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.crm_set_work_pin(uuid,uuid,timestamptz,timestamptz,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_set_work_pin(uuid,uuid,timestamptz,timestamptz,text,boolean) TO service_role;


CREATE INDEX crm_flow_contact_attempts ON public.whatsapp_send_attempts (business_id,contact_id,created_at DESC,request_id DESC);
CREATE INDEX crm_flow_agent_replies ON public.messages (business_id,contact_id,timestamp DESC)
  WHERE sender='agent' AND status IN ('sent','delivered','read');

CREATE TABLE public.crm_flow_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','paused','ended','completed')),
  day_start timestamptz NOT NULL,
  day_end timestamptz NOT NULL,
  queue_keys text[] NOT NULL CHECK (cardinality(queue_keys) BETWEEN 1 AND 100),
  current_key text,
  completed_keys text[] NOT NULL DEFAULT '{}',
  skipped_keys text[] NOT NULL DEFAULT '{}',
  deferred_keys text[] NOT NULL DEFAULT '{}',
  filter_kind text NOT NULL DEFAULT 'all' CHECK (filter_kind IN ('all','task','conversation','viewing','inquiry')),
  version integer NOT NULL DEFAULT 1,
  last_request uuid,
  last_change jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX crm_flow_one_current_session ON public.crm_flow_sessions (business_id,user_id)
  WHERE state IN ('active','paused');
ALTER TABLE public.crm_flow_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_flow_sessions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.crm_flow_sessions TO service_role;

CREATE FUNCTION public.crm_begin_flow(p_business uuid,p_user uuid,p_start timestamptz,p_end timestamptz,p_first text,p_filter text)
RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result uuid; items text[];
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('agent-flow:'||p_business||':'||p_user,0));
  SELECT id INTO result FROM public.crm_flow_sessions WHERE business_id=p_business AND user_id=p_user AND state IN ('active','paused');
  IF result IS NOT NULL THEN RETURN result; END IF;
  SELECT array_agg(q.item_key ORDER BY q.pinned DESC,q.priority,q.work_at,q.item_key) INTO items
  FROM (SELECT * FROM public.crm_work_queue(p_business,p_user,p_start,p_end)
    WHERE p_filter='all' OR kind=p_filter OR (p_filter='viewing' AND kind='reschedule')
      OR (p_filter='conversation' AND kind IN ('reply','send')) OR (p_filter='task' AND kind='review')
    ORDER BY pinned DESC,priority,work_at,item_key LIMIT 100) q;
  IF items IS NULL THEN RAISE EXCEPTION 'queue_empty' USING ERRCODE='P0001'; END IF;
  IF p_first IS NOT NULL AND NOT p_first=ANY(items) THEN RAISE EXCEPTION 'work_unavailable' USING ERRCODE='P0001'; END IF;
  INSERT INTO public.crm_flow_sessions(business_id,user_id,day_start,day_end,queue_keys,current_key,filter_kind)
  VALUES(p_business,p_user,p_start,p_end,items,coalesce(p_first,items[1]),p_filter) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.crm_change_flow(
  p_business uuid,p_user uuid,p_id uuid,p_version integer,p_request uuid,p_action text,p_values jsonb DEFAULT '{}'
) RETURNS integer LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s public.crm_flow_sessions; item record; position integer; next_key text; did_advance boolean := false;
BEGIN
  SELECT * INTO s FROM public.crm_flow_sessions WHERE id=p_id AND business_id=p_business AND user_id=p_user FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'session_unavailable' USING ERRCODE='P0002'; END IF;
  IF s.last_request=p_request THEN
    IF s.last_change IS DISTINCT FROM jsonb_build_array(p_version,p_action,p_values) THEN
      RAISE EXCEPTION 'request_mismatch' USING ERRCODE='P0001';
    END IF;
    RETURN s.version;
  END IF;
  IF s.version<>p_version THEN RAISE EXCEPTION 'stale_session' USING ERRCODE='P0001'; END IF;
  IF s.state NOT IN ('active','paused') THEN RAISE EXCEPTION 'session_closed' USING ERRCODE='P0001'; END IF;
  IF p_action='pause' THEN s.state:='paused';
  ELSIF p_action='resume' THEN s.state:='active';
  ELSIF p_action='end' THEN s.state:='ended';
  ELSE
    IF s.state<>'active' THEN RAISE EXCEPTION 'session_paused' USING ERRCODE='P0001'; END IF;
    SELECT * INTO item FROM public.crm_work_queue(p_business,p_user,s.day_start,s.day_end) q WHERE q.item_key=s.current_key;
    IF p_action IN ('complete','defer') THEN
      IF item.kind='task' AND item.can_edit THEN
        PERFORM public.crm_work_command(p_business,p_user,item.client_id,p_request,
          CASE WHEN p_action='complete' THEN 'task_complete' ELSE 'task_defer' END,
          p_values || jsonb_build_object('taskId',item.task_id));
      ELSIF p_action='defer' OR item.kind IS NOT NULL THEN
        RAISE EXCEPTION 'work_still_open' USING ERRCODE='P0001';
      END IF;
      IF p_action='complete' AND item.kind IS NULL THEN
        -- A record can leave the queue because of reassignment, permissions
        -- or changed timing. Keep it out of the completed count.
        s.skipped_keys:=array_append(s.skipped_keys,s.current_key);
      ELSIF p_action='complete' THEN s.completed_keys:=array_append(s.completed_keys,s.current_key);
      ELSE s.deferred_keys:=array_append(s.deferred_keys,s.current_key); END IF;
      did_advance:=true;
    ELSIF p_action='skip' THEN
      s.skipped_keys:=array_append(s.skipped_keys,s.current_key);
      did_advance:=true;
    ELSIF p_action IN ('previous','next') THEN
      position:=coalesce(array_position(s.queue_keys,s.current_key),1);
      SELECT q.key INTO next_key FROM unnest(s.queue_keys) WITH ORDINALITY q(key,idx)
        WHERE (p_action='previous' AND q.idx<position OR p_action='next' AND q.idx>position)
          AND NOT q.key=ANY(s.completed_keys||s.skipped_keys||s.deferred_keys)
        ORDER BY CASE WHEN p_action='previous' THEN -q.idx ELSE q.idx END LIMIT 1;
      s.current_key:=coalesce(next_key,s.current_key);
    ELSIF p_action='select' THEN
      IF NOT coalesce((p_values->>'key')=ANY(s.queue_keys),false)
        OR (p_values->>'key')=ANY(s.completed_keys||s.skipped_keys||s.deferred_keys) THEN
        RAISE EXCEPTION 'work_unavailable' USING ERRCODE='P0001';
      END IF;
      s.current_key:=p_values->>'key';
    ELSE RAISE EXCEPTION 'invalid_action' USING ERRCODE='22023'; END IF;
  END IF;

  IF did_advance THEN
    position:=coalesce(array_position(s.queue_keys,s.current_key),1);
    SELECT q.key INTO next_key FROM unnest(s.queue_keys) WITH ORDINALITY q(key,idx)
      WHERE NOT q.key=ANY(s.completed_keys||s.skipped_keys||s.deferred_keys)
      ORDER BY (q.idx<=position),q.idx LIMIT 1;
    s.current_key:=next_key;
    IF next_key IS NULL THEN s.state:='completed'; END IF;
  END IF;
  UPDATE public.crm_flow_sessions SET state=s.state,current_key=s.current_key,completed_keys=s.completed_keys,
    skipped_keys=s.skipped_keys,deferred_keys=s.deferred_keys,last_request=p_request,
    last_change=jsonb_build_array(p_version,p_action,p_values),
    updated_at=now(),version=version+1 WHERE id=s.id RETURNING version INTO s.version;
  RETURN s.version;
END $$;

CREATE FUNCTION public.crm_search_records(p_business uuid,p_user uuid,p_query text)
RETURNS TABLE (kind text,id uuid,title text,detail text,client_id uuid,schedule_only boolean)
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH access AS (SELECT * FROM public.crm_flow_permissions(p_business,p_user)),
  term AS (SELECT lower(trim(p_query)) AS query WHERE length(trim(p_query)) BETWEEN 2 AND 100),
  clients AS (
    SELECT l.* FROM public.leads l CROSS JOIN access a WHERE l.business_id=p_business
      AND (a.is_owner OR (a.grants->>'clients' IN ('view','full') AND (l.assigned_to=p_user OR l.created_by=p_user)))
  )
  (SELECT 'client',l.id,l.name,concat_ws(' · ',nullif(l.email,''),nullif(l.phone,'')),l.id,false
    FROM clients l CROSS JOIN term t
    WHERE strpos(lower(concat_ws(' ',l.name,l.email,l.phone)),t.query)>0
    ORDER BY (lower(l.name)=t.query) DESC,l.name,l.id LIMIT 5)
  UNION ALL
  (SELECT 'opportunity',o.id,o.title,concat_ws(' · ',l.name,o.intent,o.state),l.id,false
    FROM public.crm_opportunities o JOIN clients l ON o.business_id=l.business_id AND o.lead_id=l.id CROSS JOIN term t
    WHERE strpos(lower(concat_ws(' ',o.title,l.name,o.intent)),t.query)>0
    ORDER BY (lower(o.title)=t.query) DESC,o.title,o.id LIMIT 4)
  UNION ALL
  (SELECT 'listing',l.id,l.title,concat_ws(' · ',l.street_address,l.city,l.zip),NULL,false
    FROM public.listings l CROSS JOIN access a CROSS JOIN term t WHERE l.business_id=p_business
      AND (a.is_owner OR (a.grants->>'listings' IN ('view','full') AND (l.assigned_to=p_user OR l.created_by=p_user)))
      AND strpos(lower(concat_ws(' ',l.title,l.street_address,l.city,l.zip)),t.query)>0
    ORDER BY (lower(l.title)=t.query) DESC,l.title,l.id LIMIT 4)
  UNION ALL
  (SELECT 'viewing',v.id,v.lead_name,to_char(v.scheduled_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI')||' UTC · '||v.status,
      NULL,NOT (a.is_owner OR coalesce(a.grants->>'viewings' IN ('view','full'),false))
    FROM public.appointments v CROSS JOIN access a CROSS JOIN term t WHERE v.business_id=p_business
      AND (a.is_owner OR ((a.grants->>'viewings' IN ('view','full') OR a.grants->>'schedule' IN ('view','full'))
        AND (v.assigned_to=p_user OR v.created_by=p_user OR v.assigned_to IS NULL OR v.created_by IS NULL)))
      AND strpos(lower(concat_ws(' ',v.lead_name,v.lead_email,v.lead_phone,v.scheduled_at::date)),t.query)>0
    ORDER BY v.scheduled_at DESC,v.id LIMIT 4)
$$;
REVOKE ALL ON FUNCTION public.crm_search_records(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_search_records(uuid,uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.crm_flow_permissions(uuid,uuid),public.crm_work_queue(uuid,uuid,timestamptz,timestamptz),
  public.crm_begin_flow(uuid,uuid,timestamptz,timestamptz,text,text),
  public.crm_change_flow(uuid,uuid,uuid,integer,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_flow_permissions(uuid,uuid),public.crm_work_queue(uuid,uuid,timestamptz,timestamptz),
  public.crm_begin_flow(uuid,uuid,timestamptz,timestamptz,text,text),
  public.crm_change_flow(uuid,uuid,uuid,integer,uuid,text,jsonb) TO service_role;
COMMIT;
