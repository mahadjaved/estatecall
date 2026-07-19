-- =============================================
-- Real Estate AI Calling Agent SaaS
-- Full Supabase SQL Schema
-- =============================================

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- =============================================
-- BUSINESSES TABLE
-- =============================================
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  slug text unique not null,
  logo_url text,
  phone text,
  email text,
  website text,
  address text,
  created_at timestamptz default now() not null
);

create index idx_businesses_user_id on public.businesses(user_id);
create index idx_businesses_slug on public.businesses(slug);

-- =============================================
-- AGENTS TABLE
-- =============================================
create table public.agents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  description text,
  system_prompt text,
  is_active boolean default true not null,
  created_at timestamptz default now() not null
);

create index idx_agents_business_id on public.agents(business_id);

-- =============================================
-- APPOINTMENTS TABLE
-- =============================================
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  lead_name text not null,
  lead_email text,
  lead_phone text,
  scheduled_at timestamptz not null,
  status text default 'scheduled' not null check (status in ('scheduled', 'completed', 'cancelled', 'no_show')),
  notes text,
  created_at timestamptz default now() not null
);

create index idx_appointments_business_id on public.appointments(business_id);
create index idx_appointments_agent_id on public.appointments(agent_id);
create index idx_appointments_scheduled_at on public.appointments(scheduled_at);
create index idx_appointments_status on public.appointments(status);

-- =============================================
-- LEADS TABLE
-- =============================================
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  email text,
  phone text,
  source text,
  status text default 'new' not null check (status in ('new', 'contacted', 'qualified', 'converted', 'lost')),
  notes text,
  created_at timestamptz default now() not null
);

create index idx_leads_business_id on public.leads(business_id);
create index idx_leads_status on public.leads(status);
create index idx_leads_source on public.leads(source);

-- =============================================
-- LISTINGS TABLE
-- =============================================
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  title text not null,
  description text,
  property_type text not null default 'house' check (property_type in ('house', 'apartment', 'condo', 'townhouse', 'commercial', 'land')),
  listing_type text not null default 'for_sale' check (listing_type in ('for_sale', 'for_rent')),
  status text default 'available' not null check (status in ('available', 'pending', 'sold', 'rented', 'inactive')),
  street_address text,
  city text,
  state text,
  zip text,
  price numeric,
  bedrooms integer,
  bathrooms integer,
  area_sqft integer,
  parking integer,
  year_built integer,
  virtual_tour_url text,
  photos text[] default '{}',
  features text[] default '{}',
  agent_id uuid references public.agents(id) on delete set null,
  is_active boolean default true not null,
  is_visible_to_ai boolean default true not null,
  is_featured boolean default false not null,
  created_at timestamptz default now() not null
);

create index idx_listings_business_id on public.listings(business_id);
create index idx_listings_status on public.listings(status);
create index idx_listings_property_type on public.listings(property_type);
create index idx_listings_price on public.listings(price);

-- =============================================
-- SUBSCRIPTIONS TABLE
-- =============================================
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  plan_name text default 'free' not null,
  status text default 'active' not null,
  created_at timestamptz default now() not null
);

create index idx_subscriptions_user_id on public.subscriptions(user_id);
create index idx_subscriptions_stripe_customer_id on public.subscriptions(stripe_customer_id);

-- =============================================
-- ROW LEVEL SECURITY
-- =============================================

alter table public.businesses enable row level security;
alter table public.agents enable row level security;
alter table public.appointments enable row level security;
alter table public.leads enable row level security;
alter table public.listings enable row level security;
alter table public.subscriptions enable row level security;

-- =============================================
-- RLS POLICIES: BUSINESSES
-- =============================================

create policy "Users can view their own businesses"
  on public.businesses for select
  using (auth.uid() = user_id);

create policy "Users can insert their own businesses"
  on public.businesses for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own businesses"
  on public.businesses for update
  using (auth.uid() = user_id);

create policy "Users can delete their own businesses"
  on public.businesses for delete
  using (auth.uid() = user_id);

-- =============================================
-- RLS POLICIES: AGENTS
-- =============================================

create policy "Users can view agents of their businesses"
  on public.agents for select
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can insert agents to their businesses"
  on public.agents for insert
  with check (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can update agents of their businesses"
  on public.agents for update
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can delete agents of their businesses"
  on public.agents for delete
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

-- =============================================
-- RLS POLICIES: APPOINTMENTS
-- =============================================

create policy "Users can view appointments of their businesses"
  on public.appointments for select
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can insert appointments to their businesses"
  on public.appointments for insert
  with check (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can update appointments of their businesses"
  on public.appointments for update
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can delete appointments of their businesses"
  on public.appointments for delete
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

-- =============================================
-- RLS POLICIES: LEADS
-- =============================================

create policy "Users can view leads of their businesses"
  on public.leads for select
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can insert leads to their businesses"
  on public.leads for insert
  with check (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can update leads of their businesses"
  on public.leads for update
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can delete leads of their businesses"
  on public.leads for delete
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

-- =============================================
-- RLS POLICIES: LISTINGS
-- =============================================

create policy "Users can view listings of their businesses"
  on public.listings for select
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can insert listings to their businesses"
  on public.listings for insert
  with check (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can update listings of their businesses"
  on public.listings for update
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

create policy "Users can delete listings of their businesses"
  on public.listings for delete
  using (
    business_id in (
      select id from public.businesses where user_id = auth.uid()
    )
  );

-- =============================================
-- RLS POLICIES: SUBSCRIPTIONS
-- =============================================

create policy "Users can view their own subscriptions"
  on public.subscriptions for select
  using (auth.uid() = user_id);

create policy "Users can insert their own subscriptions"
  on public.subscriptions for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own subscriptions"
  on public.subscriptions for update
  using (auth.uid() = user_id);

create policy "Users can delete their own subscriptions"
  on public.subscriptions for delete
  using (auth.uid() = user_id);
