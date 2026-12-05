-- Last time the chatter was really using the app (mouse/keys), so a forgotten clock-in can be closed at that moment.
ALTER TABLE crm_chatter_shifts ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
-- Shifts already open get a fresh grace period instead of being closed at their start time.
UPDATE crm_chatter_shifts SET last_active_at = now() WHERE ended_at IS NULL AND last_active_at IS NULL;
