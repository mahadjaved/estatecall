-- Ensure lead_email and lead_phone are nullable in appointments table
ALTER TABLE public.appointments ALTER COLUMN lead_email DROP NOT NULL;
ALTER TABLE public.appointments ALTER COLUMN lead_phone DROP NOT NULL;

-- Update RLS policies so team members with viewings or schedule permissions
-- can view and manage all appointments of their business (including webhook/widget/AI-created and unassigned ones).
DROP POLICY IF EXISTS granular_appointments_select ON public.appointments;
DROP POLICY IF EXISTS granular_appointments_insert ON public.appointments;
DROP POLICY IF EXISTS granular_appointments_update ON public.appointments;
DROP POLICY IF EXISTS granular_appointments_delete ON public.appointments;

CREATE POLICY granular_appointments_select ON public.appointments FOR SELECT TO authenticated
  USING ((public.has_business_permission(business_id, 'viewings', 'view') OR
          public.has_business_permission(business_id, 'schedule', 'view')) AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid() OR created_by IS NULL OR assigned_to IS NULL));

CREATE POLICY granular_appointments_insert ON public.appointments FOR INSERT TO authenticated
  WITH CHECK (public.has_business_permission(business_id, 'viewings', 'full') OR
              public.has_business_permission(business_id, 'schedule', 'full'));

CREATE POLICY granular_appointments_update ON public.appointments FOR UPDATE TO authenticated
  USING ((public.has_business_permission(business_id, 'viewings', 'full') OR
          public.has_business_permission(business_id, 'schedule', 'full')) AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid() OR created_by IS NULL OR assigned_to IS NULL));

CREATE POLICY granular_appointments_delete ON public.appointments FOR DELETE TO authenticated
  USING ((public.has_business_permission(business_id, 'viewings', 'full') OR
          public.has_business_permission(business_id, 'schedule', 'full')) AND
    (public.is_business_owner(business_id) OR created_by = auth.uid() OR assigned_to = auth.uid() OR created_by IS NULL OR assigned_to IS NULL));
