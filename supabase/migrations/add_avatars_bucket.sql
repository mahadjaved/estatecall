-- =====================================================================
-- avatars bucket: profile picture uploads (Settings → Your profile)
-- =====================================================================
-- Public-read (so avatar URLs render without a signed-URL round trip,
-- same tradeoff as `listing-photos`/`chat-media`), authenticated write.
-- Object paths are scoped to the uploader's own auth uid by convention
-- (`${user.id}/avatar-...`), enforced at the API layer since this app has
-- no per-object ownership column to key an RLS policy off of for Storage.
--
-- Idempotent — safe to run multiple times.
-- =====================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('avatars', 'avatars', true, 2097152)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = GREATEST(COALESCE(storage.buckets.file_size_limit, 0), 2097152);

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE policyname = 'avatars public read' AND tablename = 'objects' AND schemaname = 'storage'
  ) THEN
    CREATE POLICY "avatars public read" ON storage.objects
      FOR SELECT TO public
      USING (bucket_id = 'avatars');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE policyname = 'avatars authenticated upload' AND tablename = 'objects' AND schemaname = 'storage'
  ) THEN
    CREATE POLICY "avatars authenticated upload" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'avatars');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE policyname = 'avatars authenticated update' AND tablename = 'objects' AND schemaname = 'storage'
  ) THEN
    CREATE POLICY "avatars authenticated update" ON storage.objects
      FOR UPDATE TO authenticated
      USING (bucket_id = 'avatars')
      WITH CHECK (bucket_id = 'avatars');
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE policyname = 'avatars authenticated delete' AND tablename = 'objects' AND schemaname = 'storage'
  ) THEN
    CREATE POLICY "avatars authenticated delete" ON storage.objects
      FOR DELETE TO authenticated
      USING (bucket_id = 'avatars');
  END IF;
END $$;
