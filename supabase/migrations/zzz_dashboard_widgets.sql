BEGIN;

-- Called by the dashboard route after it resolves each module grant.
CREATE OR REPLACE FUNCTION public.estatecall_dashboard_widget(
  p_business uuid,
  p_assignee uuid,
  p_now timestamptz,
  p_end timestamptz,
  p_horizon timestamptz,
  p_widget text,
  p_band integer DEFAULT NULL,
  p_offset integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF p_widget = 'handoffs' THEN
    RETURN (
      WITH waiting AS (
        SELECT c.id, c.name, a.assigned_to, a.assigned_at,
          CASE
            WHEN a.assigned_at > p_now - interval '15 minutes' THEN 0
            WHEN a.assigned_at > p_now - interval '30 minutes' THEN 1
            ELSE 2
          END AS band
        FROM public.contacts c
        CROSS JOIN LATERAL (
          SELECT a.assigned_to, a.assigned_at, a.closed_at, a.responded_at
          FROM public.chat_assignments a
          WHERE a.business_id = c.business_id AND a.contact_id = c.id
          ORDER BY a.assigned_at DESC, a.id DESC
          LIMIT 1
        ) a
        WHERE c.business_id = p_business
          AND c.status IN ('open', 'pending')
          AND c.assigned_to = a.assigned_to
          AND (p_assignee IS NULL OR c.assigned_to = p_assignee)
          AND a.closed_at IS NULL AND a.responded_at IS NULL
      ), matching AS (
        SELECT * FROM waiting WHERE p_band IS NULL OR band = p_band
      ), page AS (
        SELECT * FROM matching ORDER BY assigned_at, id
        LIMIT (CASE WHEN p_offset IS NULL THEN 3 ELSE 20 END)
        OFFSET coalesce(p_offset, 0)
      )
      SELECT jsonb_build_object(
        'count', (SELECT count(*) FROM matching),
        'bands', (SELECT jsonb_build_array(
          count(*) FILTER (WHERE band = 0),
          count(*) FILTER (WHERE band = 1),
          count(*) FILTER (WHERE band = 2)
        ) FROM waiting),
        'rows', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', page.id, 'name', coalesce(nullif(page.name, ''), 'Unnamed contact'),
            'agentId', page.assigned_to,
            'assignedAt', page.assigned_at
          ) ORDER BY page.assigned_at, page.id)
          FROM page
        ), '[]'::jsonb)
      )
    );
  END IF;

  IF p_widget = 'viewings' THEN
    RETURN (
      WITH upcoming AS (
        SELECT a.id, a.lead_name, a.assigned_to, a.scheduled_at, a.status,
          EXISTS (
            SELECT 1 FROM public.reschedule_requests r
            WHERE r.business_id = a.business_id
              AND r.appointment_id = a.id AND r.status = 'pending'
          ) AS has_change
        FROM public.appointments a
        WHERE a.business_id = p_business
          AND (p_assignee IS NULL OR a.assigned_to = p_assignee)
          AND a.status IN ('scheduled', 'confirmed')
          AND a.scheduled_at >= p_now AND a.scheduled_at < p_end
      ), preview AS (
        SELECT * FROM upcoming ORDER BY scheduled_at, id LIMIT 3
      ), following AS (
        SELECT a.id, a.lead_name, a.assigned_to, a.scheduled_at, a.status,
          EXISTS (
            SELECT 1 FROM public.reschedule_requests r
            WHERE r.business_id = a.business_id
              AND r.appointment_id = a.id AND r.status = 'pending'
          ) AS has_change
        FROM public.appointments a
        WHERE a.business_id = p_business AND NOT EXISTS (SELECT 1 FROM upcoming)
          AND (p_assignee IS NULL OR a.assigned_to = p_assignee)
          AND a.status IN ('scheduled', 'confirmed')
          AND a.scheduled_at >= p_end AND a.scheduled_at < p_horizon
        ORDER BY a.scheduled_at, a.id LIMIT 1
      ), records AS (
        SELECT * FROM preview UNION ALL SELECT * FROM following
      ), labels AS (
        SELECT records.*, jsonb_build_object(
          'id', records.id, 'name', coalesce(nullif(lead_name, ''), 'Unnamed buyer'),
          'agentId', assigned_to,
          'scheduledAt', scheduled_at, 'status', status, 'hasChange', has_change
        ) AS payload
        FROM records
      )
      SELECT jsonb_build_object(
        'count', (SELECT count(*) FROM upcoming),
        'changes', (SELECT count(*) FROM upcoming WHERE has_change),
        'end', p_end,
        'rows', coalesce((
          SELECT jsonb_agg(payload ORDER BY scheduled_at, id)
          FROM labels WHERE scheduled_at < p_end
        ), '[]'::jsonb),
        'next', (SELECT payload FROM labels WHERE scheduled_at >= p_end)
      )
    );
  END IF;

  IF p_widget = 'pipeline' THEN
    RETURN (
      SELECT jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(stage_counts)), '[]'::jsonb))
      FROM (
        SELECT status AS stage,
          count(assigned_to) AS assigned,
          count(*) FILTER (WHERE assigned_to IS NULL) AS unassigned
        FROM public.leads
        WHERE business_id = p_business
          AND (p_assignee IS NULL OR assigned_to = p_assignee)
          AND status IN ('qualified', 'contacted', 'active', 'new')
        GROUP BY status
      ) stage_counts
    );
  END IF;

  IF p_widget = 'inventory' THEN
    RETURN (
      SELECT jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(inventory_counts)), '[]'::jsonb))
      FROM (
        SELECT CASE WHEN listing_type IN ('for_sale', 'for_rent') THEN listing_type::text ELSE 'other' END AS type,
          count(*) FILTER (WHERE is_active IS TRUE) AS published,
          count(*) FILTER (WHERE is_active IS FALSE) AS unpublished,
          count(*) FILTER (WHERE is_active IS NULL) AS unknown
        FROM public.listings
        WHERE business_id = p_business AND status = 'available'
          AND (p_assignee IS NULL OR assigned_to = p_assignee)
        GROUP BY 1
      ) inventory_counts
    );
  END IF;

  RAISE EXCEPTION 'Unknown dashboard widget';
END;
$$;

REVOKE ALL ON FUNCTION public.estatecall_dashboard_widget(
  uuid, uuid, timestamptz, timestamptz, timestamptz, text, integer, integer
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.estatecall_dashboard_widget(
  uuid, uuid, timestamptz, timestamptz, timestamptz, text, integer, integer
) TO service_role;

COMMIT;
