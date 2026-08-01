-- Interface font choice for Settings → Appearance.
--
-- Stored per user alongside theme and accent. 'inter' is the app default;
-- 'geist' and 'system' are the alternatives offered in the picker.
ALTER TABLE public.user_dashboard_preferences
  ADD COLUMN IF NOT EXISTS font TEXT NOT NULL DEFAULT 'inter';

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_dashboard_preferences_font_check'
  ) THEN
    ALTER TABLE public.user_dashboard_preferences
      ADD CONSTRAINT user_dashboard_preferences_font_check
      CHECK (font IN ('inter', 'geist', 'system'));
  END IF;
END $$;
