-- Chat widget appearance settings.
--
-- These are deliberately separate from the `websites` styling columns. The
-- widget is embedded on the realtor's own site, which may look nothing like
-- the built-in builder template — and it must stay configurable when the
-- builder is switched off entirely. Reusing websites.primary_color would tie
-- the widget's accent to a site that might not exist.

CREATE TABLE IF NOT EXISTS public.widget_settings (
  business_id  UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,

  -- Identity
  display_name    TEXT,
  welcome_message TEXT NOT NULL DEFAULT 'Hi! How can I help you today?',

  -- Appearance. `theme` is the widget's own light/dark, independent of the
  -- dashboard theme the admin happens to be using.
  theme        TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  accent_color TEXT NOT NULL DEFAULT '#0d7377',
  tinted_header BOOLEAN NOT NULL DEFAULT false,
  corner_style TEXT NOT NULL DEFAULT 'rounded' CHECK (corner_style IN ('rounded', 'sharp')),
  placement    TEXT NOT NULL DEFAULT 'bottom-right'
                 CHECK (placement IN ('bottom-right', 'bottom-left')),

  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.widget_settings ENABLE ROW LEVEL SECURITY;

-- Dashboard access mirrors the widget page's own permission.
DROP POLICY IF EXISTS widget_settings_select ON public.widget_settings;
CREATE POLICY widget_settings_select ON public.widget_settings FOR SELECT TO authenticated
  USING (public.has_business_permission(business_id, 'widget', 'view'));

DROP POLICY IF EXISTS widget_settings_write ON public.widget_settings;
CREATE POLICY widget_settings_write ON public.widget_settings FOR ALL TO authenticated
  USING (public.has_business_permission(business_id, 'widget', 'full'))
  WITH CHECK (public.has_business_permission(business_id, 'widget', 'full'));

-- The widget is rendered for anonymous visitors, so appearance must be
-- readable without a session. Only presentation lives in this table.
DROP POLICY IF EXISTS widget_settings_anon_select ON public.widget_settings;
CREATE POLICY widget_settings_anon_select ON public.widget_settings FOR SELECT TO anon
  USING (true);
