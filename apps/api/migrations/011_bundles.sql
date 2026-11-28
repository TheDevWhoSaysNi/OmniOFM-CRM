-- Bundles (Ryan, 2026-11-28): several vault items in one PPV message.
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS bundle_asset_ids uuid[];
