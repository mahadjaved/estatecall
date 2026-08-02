-- Add compact_mode column to user_dashboard_preferences
ALTER TABLE user_dashboard_preferences ADD COLUMN compact_mode BOOLEAN NOT NULL DEFAULT false;
