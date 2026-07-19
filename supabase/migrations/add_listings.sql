-- =============================================
-- MIGRATION: Add Listings Table
-- Run this in Supabase SQL Editor
-- =============================================

-- LISTINGS TABLE
create table if not exists public.listings (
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
  is_featured boolean default false not null,
  created_at timestamptz default now() not null
);

create index if not exists idx_listings_business_id on public.listings(business_id);
create index if not exists idx_listings_status on public.listings(status);
create index if not exists idx_listings_property_type on public.listings(property_type);
create index if not exists idx_listings_price on public.listings(price);

-- RLS
alter table public.listings enable row level security;

-- Only create policies if they don't exist
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can view listings of their businesses' AND tablename = 'listings') THEN
    create policy "Users can view listings of their businesses"
      on public.listings for select
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can insert listings to their businesses' AND tablename = 'listings') THEN
    create policy "Users can insert listings to their businesses"
      on public.listings for insert
      with check (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can update listings of their businesses' AND tablename = 'listings') THEN
    create policy "Users can update listings of their businesses"
      on public.listings for update
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can delete listings of their businesses' AND tablename = 'listings') THEN
    create policy "Users can delete listings of their businesses"
      on public.listings for delete
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;
