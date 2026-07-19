-- Create storage bucket for listing photos
-- Run this in Supabase SQL Editor

INSERT INTO storage.buckets (id, name, public)
VALUES ('listing-photos', 'listing-photos', true)
ON CONFLICT (id) DO NOTHING;

-- Allow authenticated uploads
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow authenticated uploads' AND tablename = 'objects' AND schemaname = 'storage') THEN
    CREATE POLICY "Allow authenticated uploads" ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (bucket_id = 'listing-photos');
  END IF;
END $$;

-- Allow public reads
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow public reads' AND tablename = 'objects' AND schemaname = 'storage') THEN
    CREATE POLICY "Allow public reads" ON storage.objects
      FOR SELECT
      TO public
      USING (bucket_id = 'listing-photos');
  END IF;
END $$;

-- Allow owner deletes
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow owner deletes' AND tablename = 'objects' AND schemaname = 'storage') THEN
    CREATE POLICY "Allow owner deletes" ON storage.objects
      FOR DELETE
      TO authenticated
      USING (bucket_id = 'listing-photos');
  END IF;
END $$;
