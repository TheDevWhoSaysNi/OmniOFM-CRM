-- Fanvue message media (ids only; links are fetched fresh because Fanvue URLs expire), GIFs, pay-to-view unlock state.
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS media_uuids text[] NOT NULL DEFAULT '{}';
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS media_type text NOT NULL DEFAULT '';
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS gif_url text NOT NULL DEFAULT '';
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS unlocked boolean NOT NULL DEFAULT false;
