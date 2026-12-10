CREATE INDEX IF NOT EXISTS idx_messages_business_contact_history
  ON public.messages (business_id, contact_id, timestamp DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_contacts_business_whatsapp_inbox
  ON public.contacts (business_id, last_message_at DESC NULLS LAST, id DESC);
