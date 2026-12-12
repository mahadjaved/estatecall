BEGIN;

-- Invoker permissions keep each source row subject to its existing RLS.
CREATE FUNCTION public.crm_client_timeline(p_business uuid,p_lead uuid,
  p_before timestamptz DEFAULT NULL,p_key text DEFAULT NULL)
RETURNS TABLE (item_key text, occurred_at timestamptz, kind text, detail text, record_id uuid, contact_id uuid)
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH client AS (
    SELECT id,business_id FROM public.leads WHERE business_id=p_business AND id=p_lead
      AND public.has_business_permission(p_business,'clients','view')
  ), contacts AS (
    SELECT c.id,c.business_id FROM public.contacts c JOIN client l ON c.business_id=l.business_id AND c.lead_id=l.id
      WHERE public.has_business_permission(p_business,'whatsapp','view')
      AND (public.is_business_owner(p_business) OR c.assigned_to=auth.uid())
  ), items AS (
    SELECT 'inquiry:'||i.id AS item_key,i.created_at AS occurred_at,'inquiry'::text AS kind,i.source AS detail,
      i.id AS record_id,NULL::uuid AS contact_id FROM public.crm_inquiries i JOIN client l ON i.business_id=l.business_id AND i.lead_id=l.id
    UNION ALL SELECT 'activity:'||a.id,a.created_at,a.kind,NULL,a.id,NULL
      FROM public.crm_activities a JOIN client l ON a.business_id=l.business_id AND a.lead_id=l.id
    UNION ALL SELECT 'appointment:'||a.id,a.scheduled_at,'viewing',a.status,a.id,NULL
      FROM public.appointments a JOIN client l ON a.business_id=l.business_id AND a.lead_id=l.id
      WHERE public.has_business_permission(p_business,'schedule','view') OR public.has_business_permission(p_business,'viewings','view')
    UNION ALL SELECT 'transcript:'||t.id,t.created_at,'transcript',NULL,t.id,NULL
      FROM public.chat_logs t JOIN client l ON t.business_id=l.business_id AND t.lead_id=l.id
      WHERE public.has_business_permission(p_business,'logs','view')
    UNION ALL SELECT 'message:'||m.id,m.timestamp,'whatsapp_message',left(m.content,240),m.id,m.contact_id
      FROM public.messages m JOIN contacts c ON m.business_id=c.business_id AND m.contact_id=c.id
    UNION ALL SELECT 'note:'||n.id,n.created_at,'whatsapp_note',left(n.body,240),n.id,n.contact_id
      FROM public.contact_notes n JOIN contacts c ON n.business_id=c.business_id AND n.contact_id=c.id
    UNION ALL SELECT 'transfer:'||a.id,a.assigned_at,'whatsapp_transfer',a.source,a.id,a.contact_id
      FROM public.chat_assignments a JOIN contacts c ON a.business_id=c.business_id AND a.contact_id=c.id
      WHERE NOT EXISTS (SELECT 1 FROM public.crm_activities e WHERE e.business_id=p_business
        AND e.lead_id=p_lead AND e.event_key='chat-assignment:'||a.id)
  )
  SELECT * FROM items i
    WHERE p_before IS NULL OR (i.occurred_at,i.item_key) < (p_before,p_key)
    ORDER BY i.occurred_at DESC,i.item_key DESC LIMIT 31
$$;
REVOKE ALL ON FUNCTION public.crm_client_timeline(uuid,uuid,timestamptz,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_client_timeline(uuid,uuid,timestamptz,text) TO authenticated;

COMMIT;
