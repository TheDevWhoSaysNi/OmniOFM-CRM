-- Phase 2: Clerk-style invites + verified email flag.
ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS crm_workspace_invites (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  email         text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin', 'manager', 'chatter')),
  token_hash    bytea NOT NULL UNIQUE,
  invited_by    uuid REFERENCES crm_users(id) ON DELETE SET NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'declined')),
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  accepted_at   timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_invites_pending_email
  ON crm_workspace_invites(workspace_id, email) WHERE status = 'pending';
