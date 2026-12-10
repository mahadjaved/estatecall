ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS interactive_data jsonb;
ALTER TABLE public.quick_replies ADD COLUMN IF NOT EXISTS interactive_data jsonb;
