-- =============================================
-- MIGRATION: Add Reschedule Requests & Notifications Tables
-- =============================================

create table if not exists public.reschedule_requests (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  client_email text not null,
  client_name text,
  new_scheduled_at timestamptz not null,
  status text default 'pending' not null check (status in ('pending', 'approved', 'denied')),
  created_at timestamptz default now() not null
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  type text not null check (type in ('ticket', 'appointment', 'reschedule')),
  title text not null,
  description text,
  is_read boolean default false not null,
  ref_id uuid,
  created_at timestamptz default now() not null
);

create index if not exists idx_reschedule_requests_appointment on public.reschedule_requests(appointment_id);
create index if not exists idx_notifications_business_id on public.notifications(business_id);

alter table public.reschedule_requests enable row level security;
alter table public.notifications enable row level security;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can view reschedule requests' AND tablename = 'reschedule_requests') THEN
    create policy "Public can view reschedule requests"
      on public.reschedule_requests for select using (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can insert reschedule requests' AND tablename = 'reschedule_requests') THEN
    create policy "Public can insert reschedule requests"
      on public.reschedule_requests for insert with check (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can update reschedule requests' AND tablename = 'reschedule_requests') THEN
    create policy "Public can update reschedule requests"
      on public.reschedule_requests for update using (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can view notifications' AND tablename = 'notifications') THEN
    create policy "Owner can view notifications"
      on public.notifications for select
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can insert notifications' AND tablename = 'notifications') THEN
    create policy "Owner can insert notifications"
      on public.notifications for insert
      with check (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner can update notifications' AND tablename = 'notifications') THEN
    create policy "Owner can update notifications"
      on public.notifications for update
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can view notifications' AND tablename = 'notifications') THEN
    create policy "Public can view notifications"
      on public.notifications for select using (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can insert notifications' AND tablename = 'notifications') THEN
    create policy "Public can insert notifications"
      on public.notifications for insert with check (true);
  END IF;
END $$;
