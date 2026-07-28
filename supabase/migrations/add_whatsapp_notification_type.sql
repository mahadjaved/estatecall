-- Allow WhatsApp inbound messages as a first-class notification type.
-- The original notifications CHECK only permitted ticket/appointment/reschedule.

DO $$
BEGIN
  -- Drop any check constraint on notifications.type (name varies by migration path)
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'notifications'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%type%'
  ) THEN
    EXECUTE (
      SELECT 'ALTER TABLE public.notifications DROP CONSTRAINT ' || quote_ident(c.conname)
      FROM pg_constraint c
      JOIN pg_class t ON c.conrelid = t.oid
      JOIN pg_namespace n ON t.relnamespace = n.oid
      WHERE n.nspname = 'public'
        AND t.relname = 'notifications'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%type%'
      LIMIT 1
    );
  END IF;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('ticket', 'appointment', 'reschedule', 'whatsapp', 'message'));

-- Helpful for badge queries
CREATE INDEX IF NOT EXISTS idx_notifications_business_unread
  ON public.notifications (business_id, is_read)
  WHERE is_read = false;
