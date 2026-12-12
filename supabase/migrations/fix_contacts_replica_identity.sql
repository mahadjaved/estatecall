-- PostgreSQL 18 cannot publish updates with REPLICA IDENTITY FULL when the
-- generated whatsapp_waiting_since column is excluded from the publication.
-- The dashboard consumes the contact primary key from old row payloads.
ALTER TABLE public.contacts REPLICA IDENTITY DEFAULT;
