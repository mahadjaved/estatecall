BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS crm_task_booking_appointment_key ON public.appointments (business_id,id);
ALTER TABLE public.crm_tasks
  ADD COLUMN IF NOT EXISTS booking_appointment_id uuid,
  ADD COLUMN IF NOT EXISTS booking_step text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.crm_tasks'::regclass AND conname='crm_task_booking_appointment_fk') THEN
    ALTER TABLE public.crm_tasks ADD CONSTRAINT crm_task_booking_appointment_fk
      FOREIGN KEY (business_id, booking_appointment_id) REFERENCES public.appointments(business_id,id)
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.crm_tasks'::regclass AND conname='crm_task_booking_step_check') THEN
    ALTER TABLE public.crm_tasks ADD CONSTRAINT crm_task_booking_step_check CHECK (
      (booking_appointment_id IS NULL AND booking_step IS NULL) OR
      (booking_appointment_id IS NOT NULL AND booking_step IS NOT NULL
        AND booking_step IN ('arranged','prepare','outcome','follow_up','recovery'))
    );
  END IF;
END;
$$;
CREATE UNIQUE INDEX IF NOT EXISTS crm_task_booking_step_key
  ON public.crm_tasks (business_id,booking_appointment_id,booking_step) WHERE booking_appointment_id IS NOT NULL;

-- The receipt is inserted only by a successful shared booking command. This
-- hook runs before commit and is skipped when the command returns a replay.
CREATE OR REPLACE FUNCTION public.crm_apply_booking_tasks()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  booking public.appointments;
  op public.crm_opportunities;
  arrangement public.crm_tasks;
  event text := NEW.payload->>'command';
  source text := split_part(NEW.scope,':',1);
  actor uuid;
  target_opportunity uuid;
  inferred boolean := false;
  replace_primary boolean := false;
  action_zone text;
  subject text;
  task_step text;
  task_kind text;
  task_title text;
BEGIN
  IF event IS NULL OR event NOT IN ('create','approve','reschedule','approve_reschedule','cancel','complete','no_show')
    OR NEW.appointment_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO booking FROM public.appointments a WHERE a.business_id=NEW.business_id AND a.id=NEW.appointment_id;
  IF NOT FOUND OR booking.lead_id IS NULL OR booking.status='pending' THEN RETURN NEW; END IF;
  IF source IN ('schedule','viewings','whatsapp_agent') THEN actor := split_part(NEW.scope,':',2)::uuid; END IF;

  target_opportunity := booking.booking_opportunity_id;
  IF target_opportunity IS NULL THEN
    SELECT t.opportunity_id INTO target_opportunity FROM public.crm_tasks t
      WHERE t.business_id=booking.business_id AND t.booking_appointment_id=booking.id AND t.booking_step='prepare';
  END IF;

  IF target_opportunity IS NULL AND event IN ('create','approve') AND booking.booking_kind='showing' THEN
    -- Match the canonical client and a single eligible arrange-viewing opportunity.
    -- Public bookings supply no authority to choose someone else's opportunity.
    SELECT CASE WHEN count(*)=1 THEN (array_agg(candidate.id))[1] END
    INTO target_opportunity
    FROM (
      SELECT o.id FROM public.crm_opportunities o
      WHERE o.business_id=booking.business_id AND o.lead_id=booking.lead_id AND o.state='active'
        AND public.crm_client_work_access(o.business_id,o.owner_id,o.lead_id,true)
        AND (actor IS NULL OR EXISTS (SELECT 1 FROM public.businesses b WHERE b.id=o.business_id AND b.user_id=actor)
          OR (o.owner_id=actor AND public.crm_client_work_access(o.business_id,actor,o.lead_id,true)))
        AND EXISTS (
          SELECT 1 FROM public.crm_tasks t WHERE t.business_id=o.business_id AND t.opportunity_id=o.id
            AND t.kind='arrange_viewing' AND t.state IN ('open','in_progress','snoozed')
        )
      LIMIT 2
    ) AS candidate;
    inferred := target_opportunity IS NOT NULL;
  END IF;
  IF target_opportunity IS NULL THEN RETURN NEW; END IF;

  -- Manual task commands take this same row lock before changing its actions.
  SELECT * INTO op FROM public.crm_opportunities o
    WHERE o.business_id=booking.business_id AND o.id=target_opportunity AND o.lead_id=booking.lead_id FOR UPDATE;
  IF NOT FOUND OR op.state NOT IN ('active','paused') THEN RETURN NEW; END IF;
  action_zone := CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=booking.timezone)
    THEN booking.timezone ELSE 'UTC' END;
  subject := CASE booking.booking_kind WHEN 'showing' THEN 'viewing' ELSE 'consultation' END;

  IF event IN ('create','approve','reschedule','approve_reschedule') THEN
    IF op.state='paused' THEN
      UPDATE public.crm_tasks t SET due_at=dates.due_at,timezone=action_zone,version=t.version+1
        FROM (VALUES ('prepare',booking.scheduled_at-interval '30 minutes'),('outcome',booking.ends_at))
          AS dates(step,due_at)
        WHERE t.business_id=op.business_id AND t.opportunity_id=op.id AND t.booking_appointment_id=booking.id
          AND t.booking_step=dates.step AND t.state IN ('open','in_progress','snoozed')
          AND (t.due_at,t.timezone) IS DISTINCT FROM (dates.due_at,action_zone);
      RETURN NEW;
    END IF;
    IF NOT public.crm_client_work_access(op.business_id,op.owner_id,op.lead_id,true) THEN RETURN NEW; END IF;
    IF booking.booking_kind='showing' AND event IN ('create','approve') THEN
      SELECT t.* INTO arrangement FROM public.crm_tasks t
        WHERE t.business_id=op.business_id AND t.opportunity_id=op.id
          AND t.kind='arrange_viewing' AND t.state IN ('open','in_progress','snoozed')
          AND (t.is_primary OR NOT EXISTS (
            SELECT 1 FROM public.crm_tasks peer
            WHERE peer.business_id=t.business_id AND peer.opportunity_id=t.opportunity_id AND peer.id<>t.id
              AND peer.kind='arrange_viewing' AND peer.state IN ('open','in_progress','snoozed')
          ))
        ORDER BY t.is_primary DESC LIMIT 1 FOR UPDATE;
      IF inferred AND arrangement.id IS NULL THEN RETURN NEW; END IF;
      IF arrangement.id IS NOT NULL THEN
        UPDATE public.crm_tasks SET state='completed',finished_at=now(),finished_by=actor,
          outcome='viewing_booked',version=version+1,
          booking_step=CASE WHEN booking_appointment_id IS NULL THEN 'arranged' ELSE booking_step END,
          booking_appointment_id=coalesce(booking_appointment_id,booking.id)
          WHERE id=arrangement.id;
        replace_primary := arrangement.is_primary;
      END IF;
    END IF;

    INSERT INTO public.crm_tasks AS task (business_id,opportunity_id,assigned_to,kind,title,is_primary,due_at,timezone,
      booking_appointment_id,booking_step)
    VALUES
      (op.business_id,op.id,op.owner_id,'other','Prepare for '||subject,replace_primary,
        booking.scheduled_at-interval '30 minutes',action_zone,booking.id,'prepare'),
      (op.business_id,op.id,op.owner_id,'other','Record '||subject||' outcome',false,
        booking.ends_at,action_zone,booking.id,'outcome')
    ON CONFLICT (business_id,booking_appointment_id,booking_step) WHERE booking_appointment_id IS NOT NULL
    DO UPDATE SET due_at=excluded.due_at,timezone=excluded.timezone,version=task.version+1
      WHERE task.state IN ('open','in_progress','snoozed')
        AND (task.due_at,task.timezone) IS DISTINCT FROM (excluded.due_at,excluded.timezone);
  ELSE
    WITH closed AS (
      UPDATE public.crm_tasks t
        SET state=CASE WHEN t.booking_step='outcome' AND event IN ('complete','no_show') THEN 'completed' ELSE 'cancelled' END,
          finished_at=now(),finished_by=actor,version=t.version+1,
          outcome=CASE WHEN t.booking_step='outcome' THEN CASE event
            WHEN 'complete' THEN subject||'_completed' WHEN 'no_show' THEN 'no_show' ELSE NULL END END,
          notes=CASE WHEN t.booking_step='outcome' AND event IN ('complete','no_show')
            THEN coalesce(nullif(trim(booking.booking_outcome),''),t.notes) ELSE t.notes END
        WHERE t.business_id=booking.business_id AND t.booking_appointment_id=booking.id
          AND t.opportunity_id=op.id AND t.booking_step IN ('prepare','outcome')
          AND t.state IN ('open','in_progress','snoozed')
        RETURNING is_primary
    )
    SELECT coalesce(bool_or(is_primary),false) INTO replace_primary FROM closed;

    IF op.state='active' THEN
      task_step := CASE event WHEN 'complete' THEN 'follow_up' ELSE 'recovery' END;
      task_kind := CASE WHEN event<>'complete' AND booking.booking_kind='showing' THEN 'arrange_viewing' ELSE 'other' END;
      task_title := CASE event WHEN 'complete' THEN 'Follow up after '||subject
        WHEN 'no_show' THEN 'Follow up on missed '||subject ELSE 'Offer a new '||subject||' time' END;
      INSERT INTO public.crm_tasks (business_id,opportunity_id,assigned_to,kind,title,is_primary,due_at,timezone,
        booking_appointment_id,booking_step)
      VALUES (op.business_id,op.id,op.owner_id,task_kind,task_title,replace_primary,now()+interval '24 hours',
        action_zone,booking.id,task_step);
    END IF;
  END IF;

  INSERT INTO public.crm_activities (business_id,lead_id,actor_id,event_key,kind,detail)
  VALUES (op.business_id,op.lead_id,actor,'booking-work:'||booking.id||':'||booking.booking_version,
    'booking_tasks_'||event,op.title);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.crm_apply_booking_tasks() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS crm_booking_tasks_on_receipt ON public.crm_booking_commands;
CREATE TRIGGER crm_booking_tasks_on_receipt AFTER INSERT ON public.crm_booking_commands
  FOR EACH ROW EXECUTE FUNCTION public.crm_apply_booking_tasks();

COMMIT;
