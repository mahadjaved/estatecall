-- ============================================================================
-- Granular dashboard permissions, Sales Agent routing, record ownership,
-- performance tracking, and per-user appearance preferences.
--
-- This migration intentionally keeps the existing internal `owner` role as the
-- immutable workspace authority. Every non-owner is normalized to the internal
-- `agent` role; their actual authority comes exclusively from `permissions`.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- --------------------------------------------------------------------------
-- Permission payloads on members and invitations
-- --------------------------------------------------------------------------
ALTER TABLE public.business_members
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.business_invitations
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Preserve existing deployments while removing role presets from all future
-- invitations. Old admin/viewer/agent rows are translated once into the
-- equivalent page-level grants.
UPDATE public.business_members
SET permissions = CASE role
  WHEN 'owner' THEN jsonb_build_object(
    'overview','full','listings','full','viewings','full','schedule','full',
    'clients','full','logs','full','ai_agent','full','whatsapp','full',
    'flows','full','widget','full','website','full','tickets','full',
    'notifications','full','sales_agents','full','settings','full'
  )
  WHEN 'admin' THEN jsonb_build_object(
    'overview','full','listings','full','viewings','full','schedule','full',
    'clients','full','logs','full','ai_agent','full','whatsapp','full',
    'flows','full','widget','full','website','full','tickets','full',
    'notifications','full','sales_agents','full','settings','full'
  )
  WHEN 'viewer' THEN jsonb_build_object(
    'overview','view','listings','view','viewings','view','schedule','view',
    'clients','view','logs','view','ai_agent','view','whatsapp','view',
    'flows','view','widget','view','website','view','tickets','view',
    'notifications','view','sales_agents','view','settings','view'
  )
  ELSE jsonb_build_object(
    'overview','view','listings','full','viewings','full','schedule','full',
    'clients','full','logs','view','ai_agent','none','whatsapp','full',
    'flows','full','widget','none','website','none','tickets','full',
    'notifications','view','sales_agents','view','settings','view'
  )
END
WHERE permissions = '{}'::jsonb OR permissions IS NULL;

UPDATE public.business_members SET role = 'agent' WHERE role <> 'owner';

UPDATE public.business_invitations
SET permissions = CASE role
  WHEN 'admin' THEN jsonb_build_object(
    'overview','full','listings','full','viewings','full','schedule','full',
    'clients','full','logs','full','ai_agent','full','whatsapp','full',
    'flows','full','widget','full','website','full','tickets','full',
    'notifications','full','sales_agents','full','settings','full'
  )
  WHEN 'viewer' THEN jsonb_build_object(
    'overview','view','listings','view','viewings','view','schedule','view',
    'clients','view','logs','view','ai_agent','view','whatsapp','view',
    'flows','view','widget','view','website','view','tickets','view',
    'notifications','view','sales_agents','view','settings','view'
  )
  ELSE jsonb_build_object(
    'overview','view','listings','full','viewings','full','schedule','full',
    'clients','full','logs','view','ai_agent','none','whatsapp','full',
    'flows','full','widget','none','website','none','tickets','full',
    'notifications','view','sales_agents','view','settings','view'
  )
END
WHERE permissions = '{}'::jsonb OR permissions IS NULL;
UPDATE public.business_invitations SET role = 'agent';
ALTER TABLE public.business_invitations ALTER COLUMN role SET DEFAULT 'agent';

CREATE OR REPLACE FUNCTION public.permission_access_rank(access_text TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE access_text WHEN 'full' THEN 2 WHEN 'view' THEN 1 ELSE 0 END;
$$;

CREATE OR REPLACE FUNCTION public.is_business_owner(target_business_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE b.id = target_business_id AND b.user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.business_members bm
    WHERE bm.business_id = target_business_id
      AND bm.user_id = auth.uid()
      AND bm.role = 'owner'
      AND bm.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.business_permission(
  target_business_id UUID,
  module_key TEXT
)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_business_owner(target_business_id) THEN 'full'
    ELSE COALESCE((
      SELECT CASE
        WHEN bm.permissions ->> module_key IN ('view', 'full')
          THEN bm.permissions ->> module_key
        ELSE 'none'
      END
      FROM public.business_members bm
      WHERE bm.business_id = target_business_id
        AND bm.user_id = auth.uid()
        AND bm.is_active = true
      LIMIT 1
    ), 'none')
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_business_permission(
  target_business_id UUID,
  module_key TEXT,
  minimum_access TEXT DEFAULT 'view'
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.permission_access_rank(public.business_permission(target_business_id, module_key))
       >= public.permission_access_rank(minimum_access);
$$;

GRANT EXECUTE ON FUNCTION public.is_business_owner(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.business_permission(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_business_permission(UUID, TEXT, TEXT) TO authenticated, service_role;

-- --------------------------------------------------------------------------
-- Per-user dashboard preferences
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_dashboard_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  accent TEXT NOT NULL DEFAULT 'teal',
  sidebar_collapsed BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.user_dashboard_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dashboard_preferences_select ON public.user_dashboard_preferences;
DROP POLICY IF EXISTS dashboard_preferences_insert ON public.user_dashboard_preferences;
DROP POLICY IF EXISTS dashboard_preferences_update ON public.user_dashboard_preferences;
CREATE POLICY dashboard_preferences_select ON public.user_dashboard_preferences FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY dashboard_preferences_insert ON public.user_dashboard_preferences FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY dashboard_preferences_update ON public.user_dashboard_preferences FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- --------------------------------------------------------------------------
-- Operational row ownership / assignment
-- --------------------------------------------------------------------------
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL;

UPDATE public.listings l SET created_by = b.user_id FROM public.businesses b
  WHERE l.business_id = b.id AND l.created_by IS NULL;
UPDATE public.leads l SET created_by = b.user_id FROM public.businesses b
  WHERE l.business_id = b.id AND l.created_by IS NULL;
UPDATE public.appointments a SET created_by = b.user_id FROM public.businesses b
  WHERE a.business_id = b.id AND a.created_by IS NULL;
UPDATE public.tickets t SET created_by = b.user_id FROM public.businesses b
  WHERE t.business_id = b.id AND t.created_by IS NULL;

CREATE INDEX IF NOT EXISTS idx_listings_created_by ON public.listings(created_by);
CREATE INDEX IF NOT EXISTS idx_listings_assigned_to ON public.listings(assigned_to);
CREATE INDEX IF NOT EXISTS idx_leads_created_by ON public.leads(created_by);
CREATE INDEX IF NOT EXISTS idx_leads_assigned_to ON public.leads(assigned_to);
CREATE INDEX IF NOT EXISTS idx_appointments_created_by ON public.appointments(created_by);
CREATE INDEX IF NOT EXISTS idx_appointments_assigned_to ON public.appointments(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tickets_created_by ON public.tickets(created_by);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned_to ON public.tickets(assigned_to);

-- --------------------------------------------------------------------------
-- Chat assignment state, routing settings/rules, history, and attribution
-- --------------------------------------------------------------------------
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS assignment_source TEXT,
  ADD COLUMN IF NOT EXISTS assignment_listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ai_handoff_summary TEXT;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS sender_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS recipient_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_contacts_business_assigned ON public.contacts(business_id, assigned_to);
CREATE INDEX IF NOT EXISTS idx_messages_sender_user ON public.messages(sender_user_id);

CREATE TABLE IF NOT EXISTS public.chat_transfer_settings (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'round_robin' CHECK (mode IN ('round_robin', 'fixed')),
  fixed_agent_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  inactivity_minutes INTEGER NOT NULL DEFAULT 1440 CHECK (inactivity_minutes BETWEEN 5 AND 10080),
  round_robin_cursor INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_routing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  sales_agent_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, listing_id)
);

CREATE TABLE IF NOT EXISTS public.chat_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  assigned_to UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('manual', 'ai_round_robin', 'ai_fixed', 'ai_rule')),
  listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_chat_assignments_agent ON public.chat_assignments(business_id, assigned_to, assigned_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_assignments_contact ON public.chat_assignments(contact_id, assigned_at DESC);

INSERT INTO public.chat_transfer_settings (business_id)
SELECT id FROM public.businesses
ON CONFLICT (business_id) DO NOTHING;

-- Atomic cursor claim: concurrent webhook deliveries cannot hand two
-- consecutive chats to the same round-robin slot.
CREATE OR REPLACE FUNCTION public.next_round_robin_sales_agent(
  target_business_id UUID,
  eligible_agent_ids UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_cursor INTEGER;
  agent_count INTEGER;
  selected UUID;
BEGIN
  agent_count := COALESCE(array_length(eligible_agent_ids, 1), 0);
  IF agent_count = 0 THEN RETURN NULL; END IF;

  INSERT INTO public.chat_transfer_settings (business_id)
  VALUES (target_business_id)
  ON CONFLICT (business_id) DO NOTHING;

  SELECT round_robin_cursor INTO current_cursor
  FROM public.chat_transfer_settings
  WHERE business_id = target_business_id
  FOR UPDATE;

  current_cursor := GREATEST(COALESCE(current_cursor, 0), 0);
  selected := eligible_agent_ids[(current_cursor % agent_count) + 1];
  UPDATE public.chat_transfer_settings
  SET round_robin_cursor = (current_cursor + 1) % agent_count,
      updated_at = now()
  WHERE business_id = target_business_id;
  RETURN selected;
END;
$$;
REVOKE ALL ON FUNCTION public.next_round_robin_sales_agent(UUID, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_round_robin_sales_agent(UUID, UUID[]) TO service_role;

ALTER TABLE public.chat_transfer_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_routing_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_transfer_settings_select ON public.chat_transfer_settings;
DROP POLICY IF EXISTS chat_transfer_settings_modify ON public.chat_transfer_settings;
CREATE POLICY chat_transfer_settings_select ON public.chat_transfer_settings FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'sales_agents', 'view'));
CREATE POLICY chat_transfer_settings_modify ON public.chat_transfer_settings FOR ALL TO authenticated
  USING (public.is_business_owner(business_id)) WITH CHECK (public.is_business_owner(business_id));

DROP POLICY IF EXISTS chat_routing_rules_select ON public.chat_routing_rules;
DROP POLICY IF EXISTS chat_routing_rules_modify ON public.chat_routing_rules;
CREATE POLICY chat_routing_rules_select ON public.chat_routing_rules FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'sales_agents', 'view'));
CREATE POLICY chat_routing_rules_modify ON public.chat_routing_rules FOR ALL TO authenticated
  USING (public.is_business_owner(business_id)) WITH CHECK (public.is_business_owner(business_id));

DROP POLICY IF EXISTS chat_assignments_select ON public.chat_assignments;
CREATE POLICY chat_assignments_select ON public.chat_assignments FOR SELECT TO authenticated
  USING (
    public.is_business_owner(business_id)
    OR (
      assigned_to = auth.uid()
      AND public.has_business_permission(business_id, 'sales_agents', 'view')
    )
  );

-- Mark the latest assignment responded when that exact agent sends the first
-- human message. This is database-side so replies from every API/UI path count.
CREATE OR REPLACE FUNCTION public.mark_chat_assignment_responded()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.sender = 'agent' AND NEW.sender_user_id IS NOT NULL AND NEW.status <> 'failed' THEN
    UPDATE public.chat_assignments ca
    SET responded_at = COALESCE(ca.responded_at, NEW.timestamp)
    WHERE ca.id = (
      SELECT id FROM public.chat_assignments
      WHERE contact_id = NEW.contact_id
        AND assigned_to = NEW.sender_user_id
        AND closed_at IS NULL
      ORDER BY assigned_at DESC
      LIMIT 1
    );
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS messages_mark_assignment_responded ON public.messages;
CREATE TRIGGER messages_mark_assignment_responded
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.mark_chat_assignment_responded();

-- --------------------------------------------------------------------------
-- Replace the broad team policy on operational rows with permission + owner
-- scoping. Existing owner-only policies may remain: they grant nothing extra
-- to Sales Agents. Known public-wide policies are replaced with anon-only
-- equivalents where the public site/portal still needs them.
-- --------------------------------------------------------------------------
DROP POLICY IF EXISTS "Team members manage listings" ON public.listings;
DROP POLICY IF EXISTS "Team members manage leads" ON public.leads;
DROP POLICY IF EXISTS "Team members manage appointments" ON public.appointments;
DROP POLICY IF EXISTS "Team members manage tickets" ON public.tickets;
DROP POLICY IF EXISTS "Team members manage contacts" ON public.contacts;
DROP POLICY IF EXISTS "Team members manage messages" ON public.messages;

DROP POLICY IF EXISTS "Public can view leads" ON public.leads;
DROP POLICY IF EXISTS "Public can insert leads" ON public.leads;
DROP POLICY IF EXISTS "Public can update leads" ON public.leads;
DROP POLICY IF EXISTS leads_public_select ON public.leads;
DROP POLICY IF EXISTS leads_public_insert ON public.leads;
DROP POLICY IF EXISTS leads_public_update ON public.leads;
CREATE POLICY leads_public_select ON public.leads FOR SELECT TO anon USING (true);
CREATE POLICY leads_public_insert ON public.leads FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY leads_public_update ON public.leads FOR UPDATE TO anon USING (true);

DROP POLICY IF EXISTS "Public upsert contacts" ON public.contacts;
DROP POLICY IF EXISTS "Public update contacts" ON public.contacts;
DROP POLICY IF EXISTS "Public read messages" ON public.messages;
DROP POLICY IF EXISTS "Public insert messages" ON public.messages;

-- Older migrations used policies with the default `TO public`, which also
-- includes authenticated users. Recreate portal access as anon-only so it
-- cannot bypass an agent's row isolation.
DROP POLICY IF EXISTS "Public can view appointments" ON public.appointments;
DROP POLICY IF EXISTS "Public can insert appointments" ON public.appointments;
DROP POLICY IF EXISTS appointments_anon_select ON public.appointments;
DROP POLICY IF EXISTS appointments_anon_insert ON public.appointments;
CREATE POLICY appointments_anon_select ON public.appointments FOR SELECT TO anon USING (true);
CREATE POLICY appointments_anon_insert ON public.appointments FOR INSERT TO anon WITH CHECK (true);

DROP POLICY IF EXISTS "Public can view tickets by email" ON public.tickets;
DROP POLICY IF EXISTS "Public can insert tickets" ON public.tickets;
DROP POLICY IF EXISTS "Public can update tickets" ON public.tickets;
DROP POLICY IF EXISTS "Public can view ticket messages" ON public.ticket_messages;
DROP POLICY IF EXISTS "Public can insert ticket messages" ON public.ticket_messages;
DROP POLICY IF EXISTS tickets_anon_select ON public.tickets;
DROP POLICY IF EXISTS tickets_anon_insert ON public.tickets;
DROP POLICY IF EXISTS tickets_anon_update ON public.tickets;
DROP POLICY IF EXISTS ticket_messages_anon_select ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_anon_insert ON public.ticket_messages;
CREATE POLICY tickets_anon_select ON public.tickets FOR SELECT TO anon USING (true);
CREATE POLICY tickets_anon_insert ON public.tickets FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY tickets_anon_update ON public.tickets FOR UPDATE TO anon USING (true);
CREATE POLICY ticket_messages_anon_select ON public.ticket_messages FOR SELECT TO anon USING (true);
CREATE POLICY ticket_messages_anon_insert ON public.ticket_messages FOR INSERT TO anon WITH CHECK (true);

DROP POLICY IF EXISTS "Public can view notifications" ON public.notifications;
DROP POLICY IF EXISTS "Public can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS notifications_anon_insert ON public.notifications;
CREATE POLICY notifications_anon_insert ON public.notifications FOR INSERT TO anon WITH CHECK (true);

DROP POLICY IF EXISTS granular_listings_select ON public.listings;
DROP POLICY IF EXISTS granular_listings_insert ON public.listings;
DROP POLICY IF EXISTS granular_listings_update ON public.listings;
DROP POLICY IF EXISTS granular_listings_delete ON public.listings;
CREATE POLICY granular_listings_select ON public.listings FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'listings', 'view') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));
CREATE POLICY granular_listings_insert ON public.listings FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'listings', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid()));
CREATE POLICY granular_listings_update ON public.listings FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'listings', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()))
  WITH CHECK (public.has_business_permission(business_id, 'listings', 'full'));
CREATE POLICY granular_listings_delete ON public.listings FOR DELETE TO authenticated
  USING (public.has_business_permission(business_id, 'listings', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));

DROP POLICY IF EXISTS granular_leads_select ON public.leads;
DROP POLICY IF EXISTS granular_leads_insert ON public.leads;
DROP POLICY IF EXISTS granular_leads_update ON public.leads;
DROP POLICY IF EXISTS granular_leads_delete ON public.leads;
CREATE POLICY granular_leads_select ON public.leads FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'clients', 'view') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));
CREATE POLICY granular_leads_insert ON public.leads FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'clients', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid()));
CREATE POLICY granular_leads_update ON public.leads FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'clients', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));
CREATE POLICY granular_leads_delete ON public.leads FOR DELETE TO authenticated
  USING (public.has_business_permission(business_id, 'clients', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));

DROP POLICY IF EXISTS granular_appointments_select ON public.appointments;
DROP POLICY IF EXISTS granular_appointments_insert ON public.appointments;
DROP POLICY IF EXISTS granular_appointments_update ON public.appointments;
DROP POLICY IF EXISTS granular_appointments_delete ON public.appointments;
CREATE POLICY granular_appointments_select ON public.appointments FOR SELECT TO authenticated
  USING ((public.has_business_permission(business_id, 'viewings', 'view') OR
          public.has_business_permission(business_id, 'schedule', 'view')) AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));
CREATE POLICY granular_appointments_insert ON public.appointments FOR INSERT TO authenticated
  WITH CHECK ((public.has_business_permission(business_id, 'viewings', 'full') OR
               public.has_business_permission(business_id, 'schedule', 'full')) AND
    (public.is_business_owner(business_id) OR created_by = auth.uid()));
CREATE POLICY granular_appointments_update ON public.appointments FOR UPDATE TO authenticated
  USING ((public.has_business_permission(business_id, 'viewings', 'full') OR
          public.has_business_permission(business_id, 'schedule', 'full')) AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));
CREATE POLICY granular_appointments_delete ON public.appointments FOR DELETE TO authenticated
  USING ((public.has_business_permission(business_id, 'viewings', 'full') OR
          public.has_business_permission(business_id, 'schedule', 'full')) AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));

DROP POLICY IF EXISTS granular_tickets_select ON public.tickets;
DROP POLICY IF EXISTS granular_tickets_insert ON public.tickets;
DROP POLICY IF EXISTS granular_tickets_update ON public.tickets;
DROP POLICY IF EXISTS granular_tickets_delete ON public.tickets;
CREATE POLICY granular_tickets_select ON public.tickets FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'tickets', 'view') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));
CREATE POLICY granular_tickets_insert ON public.tickets FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'tickets', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid()));
CREATE POLICY granular_tickets_update ON public.tickets FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'tickets', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));
CREATE POLICY granular_tickets_delete ON public.tickets FOR DELETE TO authenticated
  USING (public.has_business_permission(business_id, 'tickets', 'full') AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid()));

DROP POLICY IF EXISTS granular_contacts_select ON public.contacts;
DROP POLICY IF EXISTS granular_contacts_insert ON public.contacts;
DROP POLICY IF EXISTS granular_contacts_update ON public.contacts;
DROP POLICY IF EXISTS granular_contacts_delete ON public.contacts;
CREATE POLICY granular_contacts_select ON public.contacts FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'whatsapp', 'view') AND
    (public.is_business_owner(business_id) OR assigned_to = auth.uid()));
CREATE POLICY granular_contacts_insert ON public.contacts FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'whatsapp', 'full') AND public.is_business_owner(business_id));
CREATE POLICY granular_contacts_update ON public.contacts FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'whatsapp', 'full') AND
    (public.is_business_owner(business_id) OR assigned_to = auth.uid()));
CREATE POLICY granular_contacts_delete ON public.contacts FOR DELETE TO authenticated
  USING (public.has_business_permission(business_id, 'whatsapp', 'full') AND public.is_business_owner(business_id));

DROP POLICY IF EXISTS granular_messages_select ON public.messages;
DROP POLICY IF EXISTS granular_messages_insert ON public.messages;
CREATE POLICY granular_messages_select ON public.messages FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.contacts c WHERE c.id = messages.contact_id
      AND public.has_business_permission(c.business_id, 'whatsapp', 'view')
      AND (public.is_business_owner(c.business_id) OR c.assigned_to = auth.uid())
  ));
CREATE POLICY granular_messages_insert ON public.messages FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.contacts c WHERE c.id = messages.contact_id
      AND public.has_business_permission(c.business_id, 'whatsapp', 'full')
      AND (public.is_business_owner(c.business_id) OR c.assigned_to = auth.uid())
  ));

-- Child ticket messages inherit visibility/write authority from their ticket.
DROP POLICY IF EXISTS "Owner can view ticket messages" ON public.ticket_messages;
DROP POLICY IF EXISTS "Owner can insert ticket messages" ON public.ticket_messages;
DROP POLICY IF EXISTS granular_ticket_messages_select ON public.ticket_messages;
DROP POLICY IF EXISTS granular_ticket_messages_insert ON public.ticket_messages;
CREATE POLICY granular_ticket_messages_select ON public.ticket_messages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_messages.ticket_id));
CREATE POLICY granular_ticket_messages_insert ON public.ticket_messages FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.tickets t WHERE t.id = ticket_messages.ticket_id
      AND public.has_business_permission(t.business_id, 'tickets', 'full')
  ));

-- Owner-only membership administration. Members with Sales Agents page access
-- can read the roster for performance/identity labels but cannot mutate it.
DROP POLICY IF EXISTS "Business members can read roster" ON public.business_members;
DROP POLICY IF EXISTS "Admins manage business members" ON public.business_members;
DROP POLICY IF EXISTS granular_business_members_select ON public.business_members;
DROP POLICY IF EXISTS granular_business_members_modify ON public.business_members;
CREATE POLICY granular_business_members_select ON public.business_members FOR SELECT TO authenticated
  USING (user_id = auth.uid()
    OR public.has_business_permission(business_id, 'sales_agents', 'view')
    OR public.has_business_permission(business_id, 'whatsapp', 'view'));
CREATE POLICY granular_business_members_modify ON public.business_members FOR ALL TO authenticated
  USING (public.is_business_owner(business_id)) WITH CHECK (public.is_business_owner(business_id));

DROP POLICY IF EXISTS "Admins manage business invitations" ON public.business_invitations;
DROP POLICY IF EXISTS granular_business_invitations_owner ON public.business_invitations;
CREATE POLICY granular_business_invitations_owner ON public.business_invitations FOR ALL TO authenticated
  USING (public.is_business_owner(business_id)) WITH CHECK (public.is_business_owner(business_id));

-- --------------------------------------------------------------------------
-- Module policies for the remaining dashboard tables that are accessed
-- directly from browser clients.
-- --------------------------------------------------------------------------
DROP POLICY IF EXISTS "Team members manage chat_logs" ON public.chat_logs;
DROP POLICY IF EXISTS "Public insert on chat_logs" ON public.chat_logs;
DROP POLICY IF EXISTS "Public update on chat_logs" ON public.chat_logs;
DROP POLICY IF EXISTS chat_logs_anon_insert ON public.chat_logs;
DROP POLICY IF EXISTS chat_logs_anon_update ON public.chat_logs;
DROP POLICY IF EXISTS granular_chat_logs_select ON public.chat_logs;
CREATE POLICY chat_logs_anon_insert ON public.chat_logs FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY chat_logs_anon_update ON public.chat_logs FOR UPDATE TO anon USING (true);
CREATE POLICY granular_chat_logs_select ON public.chat_logs FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'logs', 'view'));

DROP POLICY IF EXISTS "Team members manage agents" ON public.agents;
DROP POLICY IF EXISTS granular_agents_select ON public.agents;
DROP POLICY IF EXISTS granular_agents_insert ON public.agents;
DROP POLICY IF EXISTS granular_agents_update ON public.agents;
DROP POLICY IF EXISTS granular_agents_delete ON public.agents;
CREATE POLICY granular_agents_select ON public.agents FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'view') OR
         public.has_business_permission(business_id, 'website', 'view') OR
         public.has_business_permission(business_id, 'listings', 'view'));
CREATE POLICY granular_agents_insert ON public.agents FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'ai_agent', 'full'));
CREATE POLICY granular_agents_update ON public.agents FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'full'));
CREATE POLICY granular_agents_delete ON public.agents FOR DELETE TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'full'));

DROP POLICY IF EXISTS "Team members manage websites" ON public.websites;
DROP POLICY IF EXISTS granular_websites_select ON public.websites;
DROP POLICY IF EXISTS granular_websites_insert ON public.websites;
DROP POLICY IF EXISTS granular_websites_update ON public.websites;
DROP POLICY IF EXISTS granular_websites_delete ON public.websites;
CREATE POLICY granular_websites_select ON public.websites FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'website', 'view'));
CREATE POLICY granular_websites_insert ON public.websites FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'website', 'full'));
CREATE POLICY granular_websites_update ON public.websites FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'website', 'full'));
CREATE POLICY granular_websites_delete ON public.websites FOR DELETE TO authenticated
  USING (public.has_business_permission(business_id, 'website', 'full'));

DROP POLICY IF EXISTS "Team members manage whatsapp_config" ON public.whatsapp_config;
DROP POLICY IF EXISTS granular_whatsapp_config_select ON public.whatsapp_config;
DROP POLICY IF EXISTS granular_whatsapp_config_modify ON public.whatsapp_config;
CREATE POLICY granular_whatsapp_config_select ON public.whatsapp_config FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'whatsapp', 'view'));
CREATE POLICY granular_whatsapp_config_modify ON public.whatsapp_config FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'whatsapp', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'whatsapp', 'full'));

DROP POLICY IF EXISTS "Team members manage ai_configs" ON public.ai_configs;
DROP POLICY IF EXISTS granular_ai_configs_select ON public.ai_configs;
DROP POLICY IF EXISTS granular_ai_configs_modify ON public.ai_configs;
CREATE POLICY granular_ai_configs_select ON public.ai_configs FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'view'));
CREATE POLICY granular_ai_configs_modify ON public.ai_configs FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'ai_agent', 'full'));

DROP POLICY IF EXISTS "Team members manage ai_knowledge_documents" ON public.ai_knowledge_documents;
DROP POLICY IF EXISTS granular_ai_documents_select ON public.ai_knowledge_documents;
DROP POLICY IF EXISTS granular_ai_documents_modify ON public.ai_knowledge_documents;
CREATE POLICY granular_ai_documents_select ON public.ai_knowledge_documents FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'view'));
CREATE POLICY granular_ai_documents_modify ON public.ai_knowledge_documents FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'ai_agent', 'full'));

DROP POLICY IF EXISTS "Team members manage ai_usage_log" ON public.ai_usage_log;
DROP POLICY IF EXISTS granular_ai_usage_select ON public.ai_usage_log;
CREATE POLICY granular_ai_usage_select ON public.ai_usage_log FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'view'));

DROP POLICY IF EXISTS "Team members manage notifications" ON public.notifications;
DROP POLICY IF EXISTS granular_notifications_select ON public.notifications;
DROP POLICY IF EXISTS granular_notifications_insert ON public.notifications;
DROP POLICY IF EXISTS granular_notifications_update ON public.notifications;
CREATE POLICY granular_notifications_select ON public.notifications FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'notifications', 'view') AND
    (public.is_business_owner(business_id) OR recipient_user_id = auth.uid()));
CREATE POLICY granular_notifications_insert ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'notifications', 'full') OR
              public.has_business_permission(business_id, 'viewings', 'full') OR
              public.has_business_permission(business_id, 'schedule', 'full') OR
              public.has_business_permission(business_id, 'tickets', 'full') OR
              public.has_business_permission(business_id, 'whatsapp', 'full'));
CREATE POLICY granular_notifications_update ON public.notifications FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'notifications', 'full') AND
    (public.is_business_owner(business_id) OR recipient_user_id = auth.uid()));

-- Existing flow role policies would treat every normalized Sales Agent as a
-- writer. Replace them with exact module permissions.
DROP POLICY IF EXISTS "Members read flows" ON public.flows;
DROP POLICY IF EXISTS "Agents write flows" ON public.flows;
DROP POLICY IF EXISTS granular_flows_select ON public.flows;
DROP POLICY IF EXISTS granular_flows_modify ON public.flows;
CREATE POLICY granular_flows_select ON public.flows FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'flows', 'view'));
CREATE POLICY granular_flows_modify ON public.flows FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'flows', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'flows', 'full'));

DROP POLICY IF EXISTS "Members read flow nodes" ON public.flow_nodes;
DROP POLICY IF EXISTS "Agents write flow nodes" ON public.flow_nodes;
DROP POLICY IF EXISTS granular_flow_nodes_select ON public.flow_nodes;
DROP POLICY IF EXISTS granular_flow_nodes_modify ON public.flow_nodes;
CREATE POLICY granular_flow_nodes_select ON public.flow_nodes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.flows f WHERE f.id = flow_nodes.flow_id
    AND public.has_business_permission(f.business_id, 'flows', 'view')));
CREATE POLICY granular_flow_nodes_modify ON public.flow_nodes FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.flows f WHERE f.id = flow_nodes.flow_id
    AND public.has_business_permission(f.business_id, 'flows', 'full')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.flows f WHERE f.id = flow_nodes.flow_id
    AND public.has_business_permission(f.business_id, 'flows', 'full')));

DROP POLICY IF EXISTS "Members read flow runs" ON public.flow_runs;
DROP POLICY IF EXISTS granular_flow_runs_select ON public.flow_runs;
CREATE POLICY granular_flow_runs_select ON public.flow_runs FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'flows', 'view'));
DROP POLICY IF EXISTS "Members read flow run events" ON public.flow_run_events;
DROP POLICY IF EXISTS granular_flow_events_select ON public.flow_run_events;
CREATE POLICY granular_flow_events_select ON public.flow_run_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.flow_runs r WHERE r.id = flow_run_events.flow_run_id
    AND public.has_business_permission(r.business_id, 'flows', 'view')));

-- Shared CRM metadata obeys the strongest relevant page grant.
DROP POLICY IF EXISTS "Team manages tags" ON public.tags;
DROP POLICY IF EXISTS "Owner manages tags" ON public.tags;
DROP POLICY IF EXISTS granular_tags_select ON public.tags;
DROP POLICY IF EXISTS granular_tags_modify ON public.tags;
CREATE POLICY granular_tags_select ON public.tags FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'settings', 'view') OR
         public.has_business_permission(business_id, 'clients', 'view') OR
         public.has_business_permission(business_id, 'whatsapp', 'view'));
CREATE POLICY granular_tags_modify ON public.tags FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'settings', 'full') OR
         public.has_business_permission(business_id, 'clients', 'full') OR
         public.has_business_permission(business_id, 'whatsapp', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'settings', 'full') OR
              public.has_business_permission(business_id, 'clients', 'full') OR
              public.has_business_permission(business_id, 'whatsapp', 'full'));

DROP POLICY IF EXISTS "Team manages contact tags" ON public.contact_tags;
DROP POLICY IF EXISTS "Owner manages contact_tags" ON public.contact_tags;
DROP POLICY IF EXISTS granular_contact_tags_select ON public.contact_tags;
DROP POLICY IF EXISTS granular_contact_tags_modify ON public.contact_tags;
CREATE POLICY granular_contact_tags_select ON public.contact_tags FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = contact_tags.contact_id
    AND (public.is_business_owner(c.business_id) OR c.assigned_to = auth.uid())
    AND public.has_business_permission(c.business_id, 'whatsapp', 'view')));
CREATE POLICY granular_contact_tags_modify ON public.contact_tags FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = contact_tags.contact_id
    AND (public.is_business_owner(c.business_id) OR c.assigned_to = auth.uid())
    AND public.has_business_permission(c.business_id, 'whatsapp', 'full')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = contact_tags.contact_id
    AND (public.is_business_owner(c.business_id) OR c.assigned_to = auth.uid())
    AND public.has_business_permission(c.business_id, 'whatsapp', 'full')));

DROP POLICY IF EXISTS "Owner manages custom_fields" ON public.custom_fields;
DROP POLICY IF EXISTS granular_custom_fields_select ON public.custom_fields;
DROP POLICY IF EXISTS granular_custom_fields_modify ON public.custom_fields;
CREATE POLICY granular_custom_fields_select ON public.custom_fields FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'settings', 'view'));
CREATE POLICY granular_custom_fields_modify ON public.custom_fields FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'settings', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'settings', 'full'));

DROP POLICY IF EXISTS "Owner manages quick_replies" ON public.quick_replies;
DROP POLICY IF EXISTS granular_quick_replies_select ON public.quick_replies;
DROP POLICY IF EXISTS granular_quick_replies_modify ON public.quick_replies;
CREATE POLICY granular_quick_replies_select ON public.quick_replies FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'whatsapp', 'view'));
CREATE POLICY granular_quick_replies_modify ON public.quick_replies FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'whatsapp', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'whatsapp', 'full'));

DROP POLICY IF EXISTS "Team members manage ai_knowledge_chunks" ON public.ai_knowledge_chunks;
DROP POLICY IF EXISTS "Owner manages ai_knowledge_chunks" ON public.ai_knowledge_chunks;
DROP POLICY IF EXISTS granular_ai_chunks_select ON public.ai_knowledge_chunks;
DROP POLICY IF EXISTS granular_ai_chunks_modify ON public.ai_knowledge_chunks;
CREATE POLICY granular_ai_chunks_select ON public.ai_knowledge_chunks FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'view'));
CREATE POLICY granular_ai_chunks_modify ON public.ai_knowledge_chunks FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'ai_agent', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'ai_agent', 'full'));

-- Portal requests remain anonymous; authenticated dashboard users are scoped
-- through the parent appointment and its Viewings/Schedule permissions.
DROP POLICY IF EXISTS "Public can view reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Public can insert reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Public can update reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS reschedule_anon_select ON public.reschedule_requests;
DROP POLICY IF EXISTS reschedule_anon_insert ON public.reschedule_requests;
DROP POLICY IF EXISTS reschedule_anon_update ON public.reschedule_requests;
DROP POLICY IF EXISTS granular_reschedule_select ON public.reschedule_requests;
DROP POLICY IF EXISTS granular_reschedule_modify ON public.reschedule_requests;
CREATE POLICY reschedule_anon_select ON public.reschedule_requests FOR SELECT TO anon USING (true);
CREATE POLICY reschedule_anon_insert ON public.reschedule_requests FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY reschedule_anon_update ON public.reschedule_requests FOR UPDATE TO anon USING (true);
CREATE POLICY granular_reschedule_select ON public.reschedule_requests FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.appointments a WHERE a.id = reschedule_requests.appointment_id));
CREATE POLICY granular_reschedule_modify ON public.reschedule_requests FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.appointments a WHERE a.id = reschedule_requests.appointment_id
    AND (public.has_business_permission(a.business_id, 'viewings', 'full') OR
         public.has_business_permission(a.business_id, 'schedule', 'full'))));
