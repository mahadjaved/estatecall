-- =====================================================================
-- chat-media bucket: agent-sent WhatsApp attachments
-- =====================================================================
-- Meta's Cloud API fetches outbound media by URL, so this bucket has to
-- be publicly readable. Uploads go through /api/whatsapp/media, which
-- authenticates the caller and validates MIME type + size first.
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('chat-media', 'chat-media', true, 104857600)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = GREATEST(COALESCE(storage.buckets.file_size_limit, 0), 104857600);

-- Public read: required so Meta can fetch the file when sending.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE policyname = 'chat-media public read' AND tablename = 'objects' AND schemaname = 'storage'
  ) THEN
    CREATE POLICY "chat-media public read" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = 'chat-media');
  END IF;
END $$;

-- Authenticated members may upload; the API route scopes the object path
-- to the caller's business id.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE policyname = 'chat-media authenticated upload' AND tablename = 'objects' AND schemaname = 'storage'
  ) THEN
    CREATE POLICY "chat-media authenticated upload" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'chat-media');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE policyname = 'chat-media authenticated delete' AND tablename = 'objects' AND schemaname = 'storage'
  ) THEN
    CREATE POLICY "chat-media authenticated delete" ON storage.objects
      FOR DELETE TO authenticated
      USING (bucket_id = 'chat-media');
  END IF;
END $$;
