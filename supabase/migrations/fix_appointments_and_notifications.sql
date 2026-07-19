-- =============================================
-- FIX: Add missing statuses to appointments + ensure notifications table exists
-- =============================================

-- 1. Drop the old check constraint and recreate with all needed statuses
ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE public.appointments ADD CONSTRAINT appointments_status_check
  CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no_show', 'pending', 'confirmed'));

-- 1b. Public policies for appointments (needed for chat widget booking API)
DROP POLICY IF EXISTS "Public can insert appointments" ON public.appointments;
DROP POLICY IF EXISTS "Public can view appointments" ON public.appointments;

CREATE POLICY "Public can insert appointments"
  ON public.appointments FOR INSERT WITH CHECK (true);

CREATE POLICY "Public can view appointments"
  ON public.appointments FOR SELECT USING (true);

-- 2. Ensure notifications table exists (idempotent)
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('ticket', 'appointment', 'reschedule')),
  title text NOT NULL,
  description text,
  is_read boolean DEFAULT false NOT NULL,
  ref_id uuid,
  created_at timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_business_id ON public.notifications(business_id);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Drop and recreate policies idempotently
DROP POLICY IF EXISTS "Public can view notifications" ON public.notifications;
DROP POLICY IF EXISTS "Public can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Owner can view notifications" ON public.notifications;
DROP POLICY IF EXISTS "Owner can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Owner can update notifications" ON public.notifications;

CREATE POLICY "Public can view notifications"
  ON public.notifications FOR SELECT USING (true);

CREATE POLICY "Public can insert notifications"
  ON public.notifications FOR INSERT WITH CHECK (true);

CREATE POLICY "Owner can view notifications"
  ON public.notifications FOR SELECT
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

CREATE POLICY "Owner can insert notifications"
  ON public.notifications FOR INSERT
  WITH CHECK (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

CREATE POLICY "Owner can update notifications"
  ON public.notifications FOR UPDATE
  USING (business_id IN (SELECT id FROM public.businesses WHERE user_id = auth.uid()));

-- 3. Ensure reschedule_requests table exists (idempotent)
CREATE TABLE IF NOT EXISTS public.reschedule_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  client_email text NOT NULL,
  client_name text,
  new_scheduled_at timestamptz NOT NULL,
  status text DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'approved', 'denied')),
  created_at timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reschedule_requests_appointment ON public.reschedule_requests(appointment_id);

ALTER TABLE public.reschedule_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Public can insert reschedule requests" ON public.reschedule_requests;
DROP POLICY IF EXISTS "Public can update reschedule requests" ON public.reschedule_requests;

CREATE POLICY "Public can view reschedule requests"
  ON public.reschedule_requests FOR SELECT USING (true);

CREATE POLICY "Public can insert reschedule requests"
  ON public.reschedule_requests FOR INSERT WITH CHECK (true);

CREATE POLICY "Public can update reschedule requests"
  ON public.reschedule_requests FOR UPDATE USING (true);

-- 4. Ensure tickets table has updated_at column
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'tickets' AND column_name = 'updated_at') THEN
    ALTER TABLE public.tickets ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
END $$;
