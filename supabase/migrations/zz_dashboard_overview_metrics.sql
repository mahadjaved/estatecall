-- These functions use the caller's existing row-level policies.
CREATE OR REPLACE FUNCTION public.dashboard_overview_metrics(
  workspace_id uuid,
  as_of timestamptz,
  recent_start timestamptz,
  prior_start timestamptz,
  today_start timestamptz,
  tomorrow_start timestamptz,
  yesterday_start timestamptz
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'stats', jsonb_build_object(
      'totalAgents', agents.total,
      'upcomingAppointments', upcoming.total,
      'newLeadsToday', leads.today,
      'availableListings', listings.total
    ),
    'deltas', jsonb_build_object(
      'agents', agents.recent - agents.prior,
      'appointments', appointments.recent - appointments.prior,
      'newLeads', leads.today - leads.yesterday,
      'availableListings', NULL
    )
  )
  FROM (
    SELECT count(*) AS total,
           count(*) FILTER (WHERE created_at >= recent_start AND created_at < as_of) AS recent,
           count(*) FILTER (WHERE created_at < recent_start AND created_at >= prior_start) AS prior
    FROM public.agents WHERE business_id = workspace_id
  ) agents
  CROSS JOIN (
    SELECT count(*) AS total FROM public.appointments
    WHERE business_id = workspace_id AND scheduled_at >= as_of
  ) upcoming
  CROSS JOIN (
    SELECT count(*) FILTER (WHERE created_at >= recent_start) AS recent,
           count(*) FILTER (WHERE created_at < recent_start) AS prior
    FROM public.appointments
    WHERE business_id = workspace_id AND created_at >= prior_start AND created_at < as_of
  ) appointments
  CROSS JOIN (
    SELECT count(*) FILTER (WHERE created_at >= today_start) AS today,
           count(*) FILTER (WHERE created_at < today_start) AS yesterday
    FROM public.leads
    WHERE business_id = workspace_id AND created_at >= yesterday_start AND created_at < tomorrow_start
  ) leads
  CROSS JOIN (
    SELECT count(*) AS total FROM public.listings
    WHERE business_id = workspace_id AND status = 'available'
  ) listings;
$$;

CREATE OR REPLACE FUNCTION public.dashboard_lead_sources(workspace_id uuid)
RETURNS TABLE(name text, count bigint, percentage integer)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT source_counts.name, source_counts.total,
         round(100 * source_counts.total / sum(source_counts.total) OVER ())::integer
  FROM (
    SELECT coalesce(nullif(source::text, ''), 'Unknown') AS name, count(*) AS total
    FROM public.leads
    WHERE business_id = workspace_id
    GROUP BY 1
  ) source_counts
  ORDER BY source_counts.total DESC, source_counts.name
  LIMIT 6;
$$;

REVOKE ALL ON FUNCTION public.dashboard_overview_metrics(uuid, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dashboard_lead_sources(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dashboard_overview_metrics(uuid, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dashboard_lead_sources(uuid) TO authenticated;
