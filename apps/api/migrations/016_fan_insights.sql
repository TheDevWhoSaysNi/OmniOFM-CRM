-- Infloww-style spender insights: keep the full Fanvue fan insights payload (spend by source, highest/last purchase,
-- subscription dates) plus online / last seen / top spender from the Fanvue chat list.
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS fan_insights jsonb NOT NULL DEFAULT '{}';
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS fan_online boolean NOT NULL DEFAULT false;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS fan_last_seen_at timestamptz;
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS fan_top_spender boolean NOT NULL DEFAULT false;
-- Re-pull insights for existing fans so the new columns fill on the next sync.
UPDATE crm_conversations SET spend_synced_at = NULL;
