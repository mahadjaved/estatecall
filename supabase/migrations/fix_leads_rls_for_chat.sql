-- =============================================
-- FIX: Public RLS policies for leads (needed for chat widget lead capture)
-- The chat API runs without auth, so it needs public read/write access to leads
-- =============================================

DROP POLICY IF EXISTS "Public can view leads" ON public.leads;
DROP POLICY IF EXISTS "Public can insert leads" ON public.leads;
DROP POLICY IF EXISTS "Public can update leads" ON public.leads;

CREATE POLICY "Public can view leads"
  ON public.leads FOR SELECT USING (true);

CREATE POLICY "Public can insert leads"
  ON public.leads FOR INSERT WITH CHECK (true);

CREATE POLICY "Public can update leads"
  ON public.leads FOR UPDATE USING (true);
