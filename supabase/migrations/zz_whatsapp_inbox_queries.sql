-- The inbox route checks module access and contact assignment before calling this.
-- The Auth schema stays private. Only the service role can resolve display names.
CREATE OR REPLACE FUNCTION public.whatsapp_inbox_assignee_names(workspace_id uuid, assignee_ids uuid[])
RETURNS TABLE(user_id uuid, full_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id, coalesce(
    CASE WHEN jsonb_typeof(u.raw_user_meta_data -> 'full_name') = 'string'
      THEN nullif(u.raw_user_meta_data ->> 'full_name', '') END,
    CASE WHEN jsonb_typeof(u.raw_user_meta_data -> 'name') = 'string'
      THEN nullif(u.raw_user_meta_data ->> 'name', '') END,
    nullif(u.email, ''),
    'Sales Agent'
  )
  FROM auth.users u
  WHERE u.id = ANY(assignee_ids)
    AND EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.business_id = workspace_id AND c.assigned_to = u.id
    );
$$;

REVOKE ALL ON FUNCTION public.whatsapp_inbox_assignee_names(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_inbox_assignee_names(uuid, uuid[]) TO service_role;

-- Close contacts and their active assignment records in the same transaction.
CREATE OR REPLACE FUNCTION public.whatsapp_close_inactive_chats(workspace_id uuid)
RETURNS integer
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH settings AS (
    SELECT least(greatest(coalesce((
      SELECT nullif(s.inactivity_minutes, 0)
      FROM public.chat_transfer_settings s WHERE s.business_id = workspace_id
    ), 1440), 5), 10080) AS minutes
  ), closed AS (
    UPDATE public.contacts c
    SET status = 'closed', closed_at = statement_timestamp(), bot_status = 'paused'
    FROM settings
    WHERE c.business_id = workspace_id AND c.status <> 'closed'
      AND c.last_message_at < statement_timestamp() - make_interval(mins => settings.minutes)
    RETURNING c.id
  ), assignments AS (
    UPDATE public.chat_assignments a
    SET closed_at = statement_timestamp()
    FROM closed
    WHERE a.business_id = workspace_id AND a.contact_id = closed.id AND a.closed_at IS NULL
  )
  SELECT count(*)::integer FROM closed;
$$;

REVOKE ALL ON FUNCTION public.whatsapp_close_inactive_chats(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_close_inactive_chats(uuid) TO service_role;
