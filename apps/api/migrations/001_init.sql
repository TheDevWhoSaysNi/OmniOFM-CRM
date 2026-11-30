-- Phase 1: users, sessions, workspaces, members, audit log. All tables prefixed crm_.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS crm_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid  text NOT NULL UNIQUE,
  email         text NOT NULL,
  name          text NOT NULL DEFAULT '',
  photo_url     text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  token_hash  bytea NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_sessions_user_idx ON crm_sessions(user_id);

CREATE TABLE IF NOT EXISTS crm_workspaces (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug           text NOT NULL UNIQUE,
  name           text NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('agency', 'creator')),
  timezone       text NOT NULL DEFAULT 'UTC',
  owner_user_id  uuid NOT NULL REFERENCES crm_users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crm_workspace_members (
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  role          text NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'chatter')),
  joined_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS crm_members_user_idx ON crm_workspace_members(user_id);

CREATE TABLE IF NOT EXISTS crm_audit_log (
  id            bigserial PRIMARY KEY,
  workspace_id  uuid REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES crm_users(id) ON DELETE SET NULL,
  action        text NOT NULL,
  detail        jsonb NOT NULL DEFAULT '{}',
  ip            text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now()
);
