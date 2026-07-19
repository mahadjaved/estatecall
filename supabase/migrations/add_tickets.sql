-- =============================================
-- MIGRATION: Add Tickets & Ticket Messages Tables
-- =============================================

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_email text not null,
  client_name text,
  subject text default 'Support Request',
  status text default 'open' not null check (status in ('open', 'in_progress', 'resolved', 'closed')),
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

create table if not exists public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  sender_type text not null check (sender_type in ('client', 'agent')),
  sender_name text,
  message text not null,
  created_at timestamptz default now() not null
);

create index if not exists idx_tickets_business_id on public.tickets(business_id);
create index if not exists idx_tickets_client_email on public.tickets(client_email);
create index if not exists idx_ticket_messages_ticket_id on public.ticket_messages(ticket_id);

alter table public.tickets enable row level security;
alter table public.ticket_messages enable row level security;

-- Owner policies for tickets
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can view own tickets' AND tablename = 'tickets') THEN
    create policy "Owner can view own tickets"
      on public.tickets for select
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can insert tickets' AND tablename = 'tickets') THEN
    create policy "Owner can insert tickets"
      on public.tickets for insert
      with check (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can update own tickets' AND tablename = 'tickets') THEN
    create policy "Owner can update own tickets"
      on public.tickets for update
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

-- Owner policies for ticket messages
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can view ticket messages' AND tablename = 'ticket_messages') THEN
    create policy "Owner can view ticket messages"
      on public.ticket_messages for select
      using (ticket_id in (select id from public.tickets where business_id in (select id from public.businesses where user_id = auth.uid())));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can insert ticket messages' AND tablename = 'ticket_messages') THEN
    create policy "Owner can insert ticket messages"
      on public.ticket_messages for insert
      with check (ticket_id in (select id from public.tickets where business_id in (select id from public.businesses where user_id = auth.uid())));
  END IF;
END $$;

-- Public API policies (for client-side access via API routes)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can view tickets by email' AND tablename = 'tickets') THEN
    create policy "Public can view tickets by email"
      on public.tickets for select
      using (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can insert tickets' AND tablename = 'tickets') THEN
    create policy "Public can insert tickets"
      on public.tickets for insert
      with check (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can update tickets' AND tablename = 'tickets') THEN
    create policy "Public can update tickets"
      on public.tickets for update
      using (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can view ticket messages' AND tablename = 'ticket_messages') THEN
    create policy "Public can view ticket messages"
      on public.ticket_messages for select
      using (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can insert ticket messages' AND tablename = 'ticket_messages') THEN
    create policy "Public can insert ticket messages"
      on public.ticket_messages for insert
      with check (true);
  END IF;
END $$;
