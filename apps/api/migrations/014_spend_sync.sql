-- Lifetime spend per fan now comes from Fanvue fan insights; remember when it was last refreshed.
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS spend_synced_at timestamptz;
