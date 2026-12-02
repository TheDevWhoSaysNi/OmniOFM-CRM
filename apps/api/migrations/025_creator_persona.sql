-- Creator persona for AI reply ideas and fan memory: age, location, timezone, personality, what she sells,
-- do and don't rules, pet names. Edited by managers in Settings.
ALTER TABLE crm_creators ADD COLUMN IF NOT EXISTS persona jsonb NOT NULL DEFAULT '{}'::jsonb;
