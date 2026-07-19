-- Add is_visible_to_ai column to listings (separate from is_active)
-- is_active = archived/active state (controls visibility on listings page)
-- is_visible_to_ai = controls whether AI agent can mention this listing in chat

ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS is_visible_to_ai boolean default true not null;
