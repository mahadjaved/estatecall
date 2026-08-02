-- Sticky sidebar preference
ALTER TABLE public.user_dashboard_preferences
  ADD COLUMN IF NOT EXISTS sidebar_sticky BOOLEAN NOT NULL DEFAULT false;
