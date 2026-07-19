CREATE TABLE IF NOT EXISTS whatsapp_config (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  phone_number_id TEXT,
  access_token TEXT,
  verify_token TEXT DEFAULT 'estatecall_verify',
  phone_number TEXT,
  is_active BOOLEAN DEFAULT false,
  auto_reply BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(business_id)
);

CREATE TABLE IF NOT EXISTS whatsapp_conversations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_phone TEXT NOT NULL,
  customer_name TEXT,
  status TEXT DEFAULT 'active' CHECK (status IN ('active','archived','blocked')),
  last_message_at TIMESTAMPTZ DEFAULT now(),
  unread_count INTEGER DEFAULT 0,
  assigned_to_bot BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_conv_business ON whatsapp_conversations(business_id);
CREATE INDEX IF NOT EXISTS idx_wa_conv_last ON whatsapp_conversations(last_message_at DESC);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES whatsapp_conversations(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('incoming','outgoing')),
  message_type TEXT DEFAULT 'text',
  content TEXT NOT NULL,
  wa_message_id TEXT,
  status TEXT DEFAULT 'sent',
  sent_by TEXT DEFAULT 'bot' CHECK (sent_by IN ('bot','admin')),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_msg_conv ON whatsapp_messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_wa_msg_created ON whatsapp_messages(created_at DESC);

ALTER TABLE whatsapp_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner full access whatsapp_config') THEN
    CREATE POLICY "Owner full access whatsapp_config" ON whatsapp_config FOR ALL
      USING (business_id IN (SELECT id FROM businesses WHERE user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner full access whatsapp_conversations') THEN
    CREATE POLICY "Owner full access whatsapp_conversations" ON whatsapp_conversations FOR ALL
      USING (business_id IN (SELECT id FROM businesses WHERE user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Owner full access whatsapp_messages') THEN
    CREATE POLICY "Owner full access whatsapp_messages" ON whatsapp_messages FOR ALL
      USING (business_id IN (SELECT id FROM businesses WHERE user_id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public insert whatsapp_messages') THEN
    CREATE POLICY "Public insert whatsapp_messages" ON whatsapp_messages FOR INSERT WITH CHECK (true);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Public upsert whatsapp_conversations') THEN
    CREATE POLICY "Public upsert whatsapp_conversations" ON whatsapp_conversations FOR ALL USING (true);
  END IF;
END $$;
