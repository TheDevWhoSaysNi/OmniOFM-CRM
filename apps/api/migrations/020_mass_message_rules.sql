-- Mass messages (Ryan, pilot): random lists, and unsend unanswered messages 8-20h after sending (before Fanvue's 24h limit).
ALTER TABLE crm_campaigns DROP CONSTRAINT IF EXISTS crm_campaigns_segment_check;
ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_segment_check
  CHECK (segment IN ('all', 'spenders', 'no_spend', 'ghosts', 'whales', 'spend100', 'spend500', 'sub3m', 'renewing', 'expired', 'random'));
ALTER TABLE crm_campaigns ADD COLUMN IF NOT EXISTS audience_limit int NOT NULL DEFAULT 0;            -- random list size
ALTER TABLE crm_campaigns ADD COLUMN IF NOT EXISTS unsend_after_hours int NOT NULL DEFAULT 12 CHECK (unsend_after_hours BETWEEN 8 AND 20);
ALTER TABLE crm_campaigns ADD COLUMN IF NOT EXISTS unsend_read boolean NOT NULL DEFAULT false;       -- also unsend read-but-unanswered
