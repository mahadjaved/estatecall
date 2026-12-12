-- Apply after the Phase 2 app is serving public chat and booking via the
-- agency-scoped server routes. Apply after historical permission migrations.
BEGIN;

DROP POLICY IF EXISTS "Public can view leads" ON public.leads;
DROP POLICY IF EXISTS "Public can insert leads" ON public.leads;
DROP POLICY IF EXISTS "Public can update leads" ON public.leads;
DROP POLICY IF EXISTS leads_public_select ON public.leads;
DROP POLICY IF EXISTS leads_public_insert ON public.leads;
DROP POLICY IF EXISTS leads_public_update ON public.leads;

DROP POLICY IF EXISTS "Public can view appointments" ON public.appointments;
DROP POLICY IF EXISTS "Public can insert appointments" ON public.appointments;
DROP POLICY IF EXISTS appointments_anon_select ON public.appointments;
DROP POLICY IF EXISTS appointments_anon_insert ON public.appointments;

DROP POLICY IF EXISTS "Public can view reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Public can insert reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Public can update reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS reschedule_anon_select ON public.reschedule_requests;
DROP POLICY IF EXISTS reschedule_anon_insert ON public.reschedule_requests;
DROP POLICY IF EXISTS reschedule_anon_update ON public.reschedule_requests;

DROP POLICY IF EXISTS "Public insert on chat_logs" ON public.chat_logs;
DROP POLICY IF EXISTS "Public update on chat_logs" ON public.chat_logs;
DROP POLICY IF EXISTS chat_logs_anon_insert ON public.chat_logs;
DROP POLICY IF EXISTS chat_logs_anon_update ON public.chat_logs;

DROP POLICY IF EXISTS "Public can view notifications" ON public.notifications;
DROP POLICY IF EXISTS "Public can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS notifications_anon_insert ON public.notifications;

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

DROP POLICY IF EXISTS "Public upsert contacts" ON public.contacts;
DROP POLICY IF EXISTS "Public update contacts" ON public.contacts;
DROP POLICY IF EXISTS "Public read messages" ON public.messages;
DROP POLICY IF EXISTS "Public insert messages" ON public.messages;

REVOKE ALL ON public.leads, public.appointments, public.reschedule_requests,
  public.chat_logs, public.notifications, public.tickets, public.ticket_messages,
  public.contacts, public.messages FROM PUBLIC, anon;

-- New WhatsApp attachments use the private bucket through a scoped API.
-- Preserve historical public object URLs while removing direct listing and writes.
DROP POLICY IF EXISTS "chat-media public read" ON storage.objects;
DROP POLICY IF EXISTS "chat-media authenticated upload" ON storage.objects;
DROP POLICY IF EXISTS "chat-media authenticated delete" ON storage.objects;

COMMIT;
