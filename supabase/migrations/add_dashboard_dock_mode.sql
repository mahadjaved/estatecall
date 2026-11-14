-- Bottom dock navigation preference (replaces CRM sidebar with bottom dock)
ALTER TABLE public.user_dashboard_preferences
  ADD COLUMN IF NOT EXISTS dock_mode BOOLEAN NOT NULL DEFAULT false;
