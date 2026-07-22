-- Add timezone column to appointments table
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS timezone text;
