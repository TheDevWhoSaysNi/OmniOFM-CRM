-- Vault media uploaded to Fanvue once per creator, so resending is instant.
CREATE TABLE IF NOT EXISTS crm_vault_fanvue (
  asset_id    uuid NOT NULL REFERENCES crm_vault_assets(id) ON DELETE CASCADE,
  creator_id  uuid NOT NULL REFERENCES crm_creators(id) ON DELETE CASCADE,
  media_uuid  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (asset_id, creator_id)
);
CREATE INDEX IF NOT EXISTS crm_msg_vault ON crm_messages(conversation_id, vault_asset_id) WHERE vault_asset_id IS NOT NULL;
