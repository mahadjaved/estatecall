-- Sticky sidebar choice for the dashboard shell (Settings → Experimental).
--
-- When true the sidebar stops floating as a rounded inset card and becomes a
-- normal full-height sidebar stuck to the side of the viewport. Stored per
-- user alongside theme, accent, font and sidebar_collapsed.
ALTER TABLE public.user_dashboard_preferences
  ADD COLUMN IF NOT EXISTS sidebar_sticky BOOLEAN NOT NULL DEFAULT false;
