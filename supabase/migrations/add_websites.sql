-- =============================================
-- MIGRATION: Add Websites Table
-- =============================================

create table if not exists public.websites (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade unique,
  template text default 'clarity' not null,
  primary_color text default '#1a3a2a' not null,
  secondary_color text default '#16a34a' not null,
  font text default 'Inter' not null,
  is_published boolean default false not null,
  agent_id uuid references public.agents(id) on delete set null,
  site_title text,
  site_description text,
  logo_url text,
  hero_heading text default 'Premium Real Estate, Exceptional Service',
  hero_subheading text default 'We help buyers, sellers, and investors find their perfect property with expert guidance and personalized service from our dedicated team.',
  hero_badge text default 'Trusted by thousands of clients',
  about_heading text default 'About Us',
  about_text text default 'We are a dedicated real estate team committed to helping you find your perfect property.',
  services_heading text default 'Our Specialties',
  services jsonb default '[]'::jsonb,
  team jsonb default '[]'::jsonb,
  testimonials jsonb default '[]'::jsonb,
  partners jsonb default '[]'::jsonb,
  faq jsonb default '[]'::jsonb,
  contact_heading text default 'Contact Us',
  contact_text text default 'Get in touch with our team.',
  footer_text text default 'All rights reserved',
  created_at timestamptz default now() not null
);

create index if not exists idx_websites_business_id on public.websites(business_id);

alter table public.websites enable row level security;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can view website of their business' AND tablename = 'websites') THEN
    create policy "Users can view website of their business"
      on public.websites for select
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can insert website for their business' AND tablename = 'websites') THEN
    create policy "Users can insert website for their business"
      on public.websites for insert
      with check (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can update website of their business' AND tablename = 'websites') THEN
    create policy "Users can update website of their business"
      on public.websites for update
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Users can delete website of their business' AND tablename = 'websites') THEN
    create policy "Users can delete website of their business"
      on public.websites for delete
      using (business_id in (select id from public.businesses where user_id = auth.uid()));
  END IF;
END $$;

-- Public read for published sites
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public can view published websites' AND tablename = 'websites') THEN
    create policy "Public can view published websites"
      on public.websites for select
      using (is_published = true);
  END IF;
END $$;
