-- Vault accepts voice notes / audio too (Fanvue mediaType "audio").
ALTER TABLE crm_vault_assets DROP CONSTRAINT IF EXISTS crm_vault_assets_media_type_check;
ALTER TABLE crm_vault_assets ADD CONSTRAINT crm_vault_assets_media_type_check CHECK (media_type IN ('image', 'video', 'audio'));
