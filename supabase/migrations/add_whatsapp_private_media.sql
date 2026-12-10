ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS wa_media_id text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS media_storage_path text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS media_filename text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS media_mime text;
CREATE INDEX IF NOT EXISTS idx_messages_whatsapp_private_media
  ON public.messages (business_id, media_url) WHERE media_url IS NOT NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('whatsapp-private-media', 'whatsapp-private-media', false, 104857600)
ON CONFLICT (id) DO NOTHING;
