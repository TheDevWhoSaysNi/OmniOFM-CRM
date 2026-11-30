-- Split inbox: a fan can be assigned to one chatter (round-robin split by spend, or by hand later).
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES crm_users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS crm_conv_assigned ON crm_conversations(workspace_id, assigned_to) WHERE assigned_to IS NOT NULL;

-- Smart Lists can be used as mass-message audiences.
ALTER TABLE crm_campaigns DROP CONSTRAINT IF EXISTS crm_campaigns_segment_check;
ALTER TABLE crm_campaigns ADD CONSTRAINT crm_campaigns_segment_check
  CHECK (segment IN ('all', 'spenders', 'no_spend', 'ghosts', 'whales', 'spend100', 'spend500', 'sub3m', 'renewing', 'expired'));

-- Vault stats look up messages by vault item.
CREATE INDEX IF NOT EXISTS crm_msg_vault ON crm_messages(vault_asset_id) WHERE vault_asset_id IS NOT NULL;
