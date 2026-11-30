-- Mass message rules (Ryan, 2026-11-28): never to whales or the no-mass list, schedule, auto-unsend unread after ~24h.
ALTER TABLE crm_campaigns DROP CONSTRAINT IF EXISTS crm_campaigns_segment_check;
ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_segment_check CHECK (segment IN ('all', 'spenders', 'no_spend', 'ghosts', 'whales'));
ALTER TABLE crm_campaigns DROP CONSTRAINT IF EXISTS crm_campaigns_status_check;
ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_status_check CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'failed'));
ALTER TABLE crm_campaigns ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;
ALTER TABLE crm_campaigns ADD COLUMN IF NOT EXISTS auto_unsend boolean NOT NULL DEFAULT true;
ALTER TABLE crm_campaigns ADD COLUMN IF NOT EXISTS unsent_count int NOT NULL DEFAULT 0;
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES crm_campaigns(id) ON DELETE SET NULL;
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS unsent_at timestamptz;
CREATE INDEX IF NOT EXISTS crm_msg_campaign ON crm_messages(campaign_id, created_at) WHERE campaign_id IS NOT NULL AND unsent_at IS NULL;
