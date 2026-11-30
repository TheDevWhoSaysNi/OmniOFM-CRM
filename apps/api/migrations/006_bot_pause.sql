-- Timed bot pause per fan (Ryan, 2026-11-27). NULL with automation_paused = paused until resumed.
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS paused_until timestamptz;
