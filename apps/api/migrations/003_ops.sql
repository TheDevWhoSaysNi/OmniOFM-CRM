-- Phases 3-8: connections, creators, inbox, vault, scripts, campaigns, shifts, workspace settings.

ALTER TABLE crm_workspaces ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}';

-- OAuth state for Fanvue connect (PKCE verifier kept server-side, single use).
CREATE TABLE IF NOT EXISTS crm_oauth_states (
  state         text PRIMARY KEY,
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  provider      text NOT NULL,
  verifier      text NOT NULL,
  expires_at    timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS crm_service_connections (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  provider         text NOT NULL CHECK (provider IN ('fanvue', 'omniofm_chatbot', 'webhook_bot')),
  auth_method      text NOT NULL CHECK (auth_method IN ('oauth', 'service_token', 'webhook')),
  mode             text NOT NULL DEFAULT '' ,            -- fanvue: agency | creator
  label            text NOT NULL DEFAULT '',
  external_id      text NOT NULL DEFAULT '',
  base_url         text NOT NULL DEFAULT '',
  credentials_enc  bytea,                                 -- AES-256-GCM JSON
  status           text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'error', 'disabled')),
  last_error       text NOT NULL DEFAULT '',
  last_synced_at   timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_conn_unique ON crm_service_connections(workspace_id, provider, external_id);

CREATE TABLE IF NOT EXISTS crm_creators (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  connection_id  uuid NOT NULL REFERENCES crm_service_connections(id) ON DELETE CASCADE,
  platform       text NOT NULL DEFAULT 'fanvue',
  external_id    text NOT NULL,
  handle         text NOT NULL DEFAULT '',
  display_name   text NOT NULL DEFAULT '',
  avatar_url     text NOT NULL DEFAULT '',
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, platform, external_id)
);

CREATE TABLE IF NOT EXISTS crm_creator_assignments (
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  creator_id    uuid NOT NULL REFERENCES crm_creators(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  PRIMARY KEY (creator_id, user_id)
);

CREATE TABLE IF NOT EXISTS crm_conversations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  creator_id         uuid NOT NULL REFERENCES crm_creators(id) ON DELETE CASCADE,
  fan_external_id    text NOT NULL,
  fan_handle         text NOT NULL DEFAULT '',
  fan_name           text NOT NULL DEFAULT '',
  fan_avatar_url     text NOT NULL DEFAULT '',
  last_message_text  text NOT NULL DEFAULT '',
  last_message_at    timestamptz,
  last_sender        text NOT NULL DEFAULT '',   -- fan | creator | bot | chatter
  unread             int NOT NULL DEFAULT 0,
  needs_human        boolean NOT NULL DEFAULT false,
  automation_paused  boolean NOT NULL DEFAULT false,
  pause_reason       text NOT NULL DEFAULT '',
  total_spend_cents  bigint NOT NULL DEFAULT 0,
  tags               text[] NOT NULL DEFAULT '{}',
  notes              text NOT NULL DEFAULT '',
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, fan_external_id)
);
CREATE INDEX IF NOT EXISTS crm_conv_ws_last ON crm_conversations(workspace_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS crm_messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  conversation_id  uuid NOT NULL REFERENCES crm_conversations(id) ON DELETE CASCADE,
  external_id      text,
  sender           text NOT NULL CHECK (sender IN ('fan', 'creator', 'bot', 'chatter')),
  sent_by          uuid REFERENCES crm_users(id) ON DELETE SET NULL,
  text             text NOT NULL DEFAULT '',
  tip_cents        bigint NOT NULL DEFAULT 0,
  price_cents      bigint NOT NULL DEFAULT 0,
  vault_asset_id   uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, external_id)
);
CREATE INDEX IF NOT EXISTS crm_msg_conv ON crm_messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS crm_msg_ws_time ON crm_messages(workspace_id, created_at);

CREATE TABLE IF NOT EXISTS crm_vault_assets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  creator_id    uuid REFERENCES crm_creators(id) ON DELETE SET NULL,
  r2_key        text NOT NULL UNIQUE,
  title         text NOT NULL,
  media_type    text NOT NULL CHECK (media_type IN ('image', 'video')),
  content_type  text NOT NULL,
  size_bytes    bigint NOT NULL,
  price_cents   bigint NOT NULL DEFAULT 0,
  tags          text[] NOT NULL DEFAULT '{}',
  created_by    uuid REFERENCES crm_users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm_scripts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  shortcut      text NOT NULL,
  category      text NOT NULL DEFAULT '',
  body          text NOT NULL,
  price_cents   bigint NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, shortcut)
);

CREATE TABLE IF NOT EXISTS crm_campaigns (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  name           text NOT NULL,
  creator_id     uuid REFERENCES crm_creators(id) ON DELETE SET NULL,  -- null = all creators
  segment        text NOT NULL CHECK (segment IN ('all', 'spenders', 'whales', 'no_spend')),
  message        text NOT NULL,
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent', 'failed')),
  sent_count     int NOT NULL DEFAULT 0,
  failed_count   int NOT NULL DEFAULT 0,
  created_by     uuid REFERENCES crm_users(id) ON DELETE SET NULL,
  sent_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm_chatter_shifts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  started_at    timestamptz NOT NULL DEFAULT now(),
  ended_at      timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_shift_open ON crm_chatter_shifts(workspace_id, user_id) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS crm_webhook_events (
  event_id     text PRIMARY KEY,
  received_at  timestamptz NOT NULL DEFAULT now()
);
